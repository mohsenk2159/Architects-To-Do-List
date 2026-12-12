// Offline desktop host. Build with the .NET Framework C# 5 compiler as a WinExe.
// Data and the single-writer lock are independent of the installed release.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Architect’s To-Do List")]
[assembly: AssemblyDescription("Offline architecture office desktop host")]
[assembly: AssemblyCompany("Mohsen Karami")]
[assembly: AssemblyProduct("Architect’s To-Do List")]
[assembly: AssemblyCopyright("Copyright © 2026 Mohsen Karami")]
[assembly: AssemblyVersion("1.8.5.0")]
[assembly: AssemblyFileVersion("1.8.5.0")]

namespace MohsenKarami.OfficeWorkspace
{
    internal sealed class CurrentRelease
    {
        public string version { get; set; }
        public string relativePath { get; set; }
        public string releaseId { get; set; }
    }

    internal sealed class PackageInfo
    {
        public string version { get; set; }
    }

    internal sealed class DesktopSettings
    {
        public string format { get; set; }
        public int version { get; set; }
        public object port { get; set; }
        public string bind { get; set; }
    }

    internal sealed class PortUnavailableException : IOException
    {
        public readonly int Port;
        public PortUnavailableException(int port, Exception inner) : base("The configured server port is unavailable.", inner) { Port = port; }
    }

    internal sealed class ReadyInfo
    {
        public string url { get; set; }
        public int pid { get; set; }
        public string dataDir { get; set; }
        public string type { get; set; }
        public string bind { get; set; }
    }

    internal sealed class HealthInfo
    {
        public bool ok { get; set; }
        public string version { get; set; }
        public string mode { get; set; }
    }

    internal sealed class Options
    {
        public bool Diagnostics;
        public bool NoBrowser;
        public bool Persian = true;
        public string DataDir;

        public static Options Parse(string[] args)
        {
            Options result = new Options();
            string selected = null;
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--diagnostics": result.Diagnostics = true; break;
                    case "--no-browser": result.NoBrowser = true; break;
                    case "--data-dir":
                        if (++i >= args.Length || selected != null) throw new ArgumentException("Invalid data directory option.");
                        selected = args[i];
                        break;
                    case "--language":
                        if (++i >= args.Length || (args[i] != "fa" && args[i] != "en")) throw new ArgumentException("Language must be fa or en.");
                        result.Persian = args[i] == "fa";
                        break;
                    default: throw new ArgumentException("Unknown desktop option.");
                }
            }
            if (selected != null && !result.Diagnostics) throw new ArgumentException("A data directory override is only supported in diagnostics mode.");
            if (selected != null && (!Regex.IsMatch(selected, "^[A-Za-z]:[\\\\/]") || selected.StartsWith("\\\\", StringComparison.Ordinal)))
                throw new ArgumentException("Diagnostics requires an absolute local data directory.");
            result.DataDir = Program.NormalizePath(selected ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MohsenKarami", "OfficeWorkspace", "Data"));
            // Diagnostics never opens a browser or modifies desktop integration.
            if (result.Diagnostics) result.NoBrowser = true;
            return result;
        }
    }

    internal static class Program
    {
        internal const string Product = "Architect’s To-Do List";
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 65536 };

        [STAThread]
        private static int Main(string[] args)
        {
            Options options = null;
            Mutex writer = null;
            bool owned = false;
            try
            {
                // A WinExe has no console code page; use the inherited diagnostic pipes
                // directly rather than Console.OutputEncoding (which needs a console).
                if (Array.IndexOf(args, "--diagnostics") >= 0)
                {
                    StreamWriter output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
                    output.AutoFlush = true;
                    Console.SetOut(output);
                    Console.SetIn(new StreamReader(Console.OpenStandardInput(), Encoding.UTF8));
                }
                options = Options.Parse(args);
                string name = MutexName(options.DataDir);
                writer = new Mutex(false, name);
                try { owned = writer.WaitOne(0, false); }
                catch (AbandonedMutexException) { owned = true; }
                if (!owned)
                {
                    if (options.Diagnostics) WriteJson(new { ok = false, @event = "already-running", code = "ALREADY_RUNNING" });
                    else
                    {
                        bool notified = false;
                        for (int i = 0; i < 10 && !notified; i++)
                        {
                            try { using (EventWaitHandle signal = EventWaitHandle.OpenExisting(name + ".Open")) { signal.Set(); notified = true; } }
                            catch (WaitHandleCannotBeOpenedException) { Thread.Sleep(100); }
                        }
                        if (!notified) MessageBox.Show(Text(options, "برنامه در حال اجرا یا به‌روزرسانی است. چند لحظه بعد دوباره تلاش کنید.", "The application is running or being updated. Please try again shortly."), Product, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    }
                    return 2;
                }
                using (EventWaitHandle openSignal = new EventWaitHandle(false, EventResetMode.AutoReset, name + ".Open"))
                using (RuntimeHost host = new RuntimeHost(options))
                {
                    if (options.Diagnostics)
                    {
                        host.Start();
                        WriteJson(new { ok = true, @event = "ready", url = host.Url, port = host.Port, pid = host.ChildId, version = host.Version, dataDir = options.DataDir });
                        // A redirected controlling pipe owns this lifetime. EOF also stops the child.
                        Thread inputThread = new Thread(delegate()
                        {
                            try
                            {
                                string line;
                                while ((line = Console.ReadLine()) != null) if (line.Trim() == "stop") break;
                            }
                            finally { host.Stop(); }
                        });
                        inputThread.IsBackground = true;
                        inputThread.Start();
                        host.WaitForExit();
                        bool clean = host.StopRequested;
                        WriteJson(new { ok = clean, @event = "stopped", code = clean ? "STOPPED" : "RUNTIME_EXITED" });
                        return clean ? 0 : 12;
                    }
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    using (TrayContext context = new TrayContext(options, host, openSignal)) Application.Run(context);
                    return host.Failed ? 12 : 0;
                }
            }
            catch (Exception error)
            {
                if ((options != null && options.Diagnostics) || Array.IndexOf(args, "--diagnostics") >= 0) WriteJson(new { ok = false, @event = "error", code = error is ArgumentException ? "INVALID_ARGUMENT" : error is PortUnavailableException ? "PORT_UNAVAILABLE" : "STARTUP_FAILED", errorType = error.GetType().Name });
                else MessageBox.Show(options == null ? "پارامتر اجرای برنامه معتبر نیست. / Invalid desktop option." : StartupMessage(options, error), Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return error is ArgumentException ? 10 : 11;
            }
            finally
            {
                if (owned && writer != null) writer.ReleaseMutex();
                if (writer != null) writer.Dispose();
            }
        }

        internal static string Text(Options options, string fa, string en) { return options.Persian ? fa : en; }
        internal static string StartupMessage(Options options, Exception error)
        {
            PortUnavailableException conflict = error as PortUnavailableException;
            if (conflict != null)
                return Text(options, "پورت انتخاب‌شده برای سرور (" + conflict.Port.ToString(CultureInfo.InvariantCulture) + ") اشغال یا مسدود است. فایل نصب را دوباره اجرا کنید و یک پورت آزاد دیگر انتخاب کنید. اطلاعات دفتر حفظ می‌شود.\n\nThe selected server port is busy or unavailable. Run Setup again and choose a different free port. Office data is preserved.", "The selected server port (" + conflict.Port.ToString(CultureInfo.InvariantCulture) + ") is busy or unavailable. Run Setup again and choose a different free port. Office data is preserved.\n\nپورت سرور اشغال یا مسدود است. نصب را دوباره اجرا کنید و پورت آزاد دیگری انتخاب کنید؛ اطلاعات دفتر حفظ می‌شود.");
            return Text(options, "اجرای برنامه ممکن نشد. سالم بودن نصب و تنظیمات پورت سرور را بررسی کنید و برنامه را دوباره اجرا کنید. برای تغییر پورت، فایل نصب را دوباره اجرا کنید. اطلاعات دفتر حذف نشده است.", "The application could not start. Check the installation and server port settings, then try again. Run Setup again to change the port. Office data has not been deleted.");
        }
        internal static void WriteJson(object value) { Console.WriteLine(Json.Serialize(value)); Console.Out.Flush(); }
        internal static string NormalizePath(string path) { return Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar); }
        internal static void EnsureNoReparse(string path)
        {
            string current = NormalizePath(path);
            while (!String.IsNullOrEmpty(current))
            {
                if (Directory.Exists(current) || File.Exists(current))
                {
                    FileAttributes attributes = File.GetAttributes(current);
                    if ((attributes & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("The office data path is redirected.");
                }
                string parent = Path.GetDirectoryName(current);
                if (parent == null || String.Equals(parent, current, StringComparison.OrdinalIgnoreCase)) break;
                current = parent;
            }
        }
        internal static string MutexName(string dataDir)
        {
            using (SHA256 hash = SHA256.Create())
                return "Local\\MohsenKarami.OfficeWorkspace." + BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(NormalizePath(dataDir).ToUpperInvariant()))).Replace("-", "").ToLowerInvariant();
        }
        internal static T ReadJson<T>(string path)
        {
            FileInfo file = new FileInfo(path);
            if (!file.Exists || file.Length <= 0 || file.Length > 65536) throw new InvalidDataException("Invalid release metadata.");
            return Json.Deserialize<T>(File.ReadAllText(path, Encoding.UTF8));
        }
        internal static string AnchoredPath(string root, string relative)
        {
            string normalized = NormalizePath(root);
            string resolved = Path.GetFullPath(Path.Combine(normalized, relative));
            if (!resolved.StartsWith(normalized + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Invalid release location.");
            // A release is an ordinary local tree; a junction must not redirect its files.
            string cursor = resolved;
            while (!String.Equals(cursor, normalized, StringComparison.OrdinalIgnoreCase))
            {
                if ((Directory.Exists(cursor) || File.Exists(cursor)) && (File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException("A release path is redirected.");
                cursor = Path.GetDirectoryName(cursor);
                if (cursor == null) throw new InvalidDataException("Invalid release location.");
            }
            return resolved;
        }
    }

    internal sealed class RuntimeHost : IDisposable
    {
        private readonly Options options;
        private readonly object sync = new object();
        private readonly ManualResetEvent ready = new ManualResetEvent(false);
        private readonly ManualResetEvent startupDone = new ManualResetEvent(false);
        private Process child;
        private ReadyInfo observed;
        private string readinessFailure;
        private bool portFailure;
        private int stopOnce;
        private int startEntered;
        private int disposed;
        private string logPath;
        public bool Failed { get; private set; }
        public bool StopRequested { get { return Interlocked.CompareExchange(ref stopOnce, 0, 0) != 0; } }
        public string Url { get; private set; }
        public string Version { get; private set; }
        public int Port { get; private set; }
        public int ChildId { get { return child == null ? 0 : child.Id; } }
        public event EventHandler Exited;

        public RuntimeHost(Options options) { this.options = options; }

        public void Start()
        {
            lock (sync)
            {
                if (disposed != 0) throw new OperationCanceledException("Desktop startup was cancelled.");
                if (startEntered != 0) throw new InvalidOperationException("Runtime startup was already requested.");
                startEntered = 1;
            }
            try
            {
                if (Interlocked.CompareExchange(ref disposed, 0, 0) != 0 || StopRequested) throw new OperationCanceledException("Desktop startup was cancelled.");
                string root = Program.NormalizePath(AppDomain.CurrentDomain.BaseDirectory);
                CurrentRelease current = Program.ReadJson<CurrentRelease>(Path.Combine(root, "current.json"));
                if (current == null || current.releaseId == null || !Regex.IsMatch(current.releaseId, "^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$") || current.relativePath != "versions/" + current.releaseId || current.version == null || !Regex.IsMatch(current.version, "^[0-9]+\\.[0-9]+\\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$"))
                    throw new InvalidDataException("Invalid current release.");
                string release = Program.AnchoredPath(root, current.relativePath);
                string app = Program.AnchoredPath(release, "app");
                string node = Program.AnchoredPath(release, "runtime/node.exe");
                string entry = Program.AnchoredPath(app, "desktop-entry.cjs");
                string server = Program.AnchoredPath(app, "server.cjs");
                string packageFile = Program.AnchoredPath(app, "package.json");
                if (!File.Exists(node) || !File.Exists(entry) || !File.Exists(server)) throw new InvalidDataException("The installed release is incomplete.");
                PackageInfo package = Program.ReadJson<PackageInfo>(packageFile);
                if (package == null || package.version != current.version) throw new InvalidDataException("Release versions do not match.");
                Version = current.version;
                DesktopSettings settings = Program.ReadJson<DesktopSettings>(Program.AnchoredPath(root, "desktop-settings.json"));
                if (settings == null || settings.format != "office-workspace-desktop-settings" || (settings.version != 1 && settings.version != 2) || !(settings.port is int) || (int)settings.port < 1024 || (int)settings.port > 65535 || (settings.bind != null && settings.bind != "loopback" && settings.bind != "lan"))
                    throw new InvalidDataException("Invalid desktop server settings.");
                int port = (int)settings.port;
                string bind = String.IsNullOrEmpty(settings.bind) ? "loopback" : settings.bind;
                Port = port;
                TcpListener portProbe = new TcpListener(bind == "lan" ? IPAddress.Any : IPAddress.Loopback, port);
                try { portProbe.Server.ExclusiveAddressUse = true; portProbe.Start(); }
                catch (SocketException conflict) { throw new PortUnavailableException(port, conflict); }
                finally { portProbe.Stop(); }
                if (options.DataDir.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || String.Equals(options.DataDir, root, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("Data must be stored outside the installation.");
                Program.EnsureNoReparse(options.DataDir);
                Directory.CreateDirectory(options.DataDir);
                // Recheck after creation to catch a redirected data directory
                // before starting the writer process.
                Program.EnsureNoReparse(options.DataDir);
                string logs = Path.Combine(Path.GetDirectoryName(options.DataDir), "Logs");
                Directory.CreateDirectory(logs);
                logPath = Path.Combine(logs, "desktop.log");
                Log("STARTING " + Version);
                ProcessStartInfo start = new ProcessStartInfo(node, Quote(entry));
                start.WorkingDirectory = app;
                start.UseShellExecute = false;
                start.CreateNoWindow = true;
                start.WindowStyle = ProcessWindowStyle.Hidden;
                start.RedirectStandardOutput = true;
                start.RedirectStandardError = true;
                start.RedirectStandardInput = true;
                start.StandardOutputEncoding = Encoding.UTF8;
                start.StandardErrorEncoding = Encoding.UTF8;
                // The bundled runtime must not execute a caller's Node startup hooks.
                foreach (string key in new string[] { "NODE_OPTIONS", "NODE_PATH", "NODE_EXTRA_CA_CERTS", "NODE_REDIRECT_WARNINGS", "OPENSSL_CONF", "SSL_CERT_FILE", "SSL_CERT_DIR" }) start.EnvironmentVariables.Remove(key);
                List<string> officeKeys = new List<string>();
                foreach (string key in start.EnvironmentVariables.Keys) if (key.StartsWith("ARCHOFFICE_", StringComparison.OrdinalIgnoreCase)) officeKeys.Add(key);
                foreach (string key in officeKeys) start.EnvironmentVariables.Remove(key);
                start.EnvironmentVariables["PORT"] = port.ToString(CultureInfo.InvariantCulture);
                start.EnvironmentVariables["ARCHOFFICE_BIND"] = bind;
                start.EnvironmentVariables["ARCHOFFICE_DATA_DIR"] = options.DataDir;
                child = new Process();
                child.StartInfo = start;
                child.EnableRaisingEvents = true;
                child.OutputDataReceived += OnOutput;
                // Drain stderr to avoid deadlock; never copy application data to a desktop log.
                child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
                {
                    if (args.Data != null && (args.Data.IndexOf("EADDRINUSE", StringComparison.Ordinal) >= 0 || args.Data.IndexOf("EACCES", StringComparison.Ordinal) >= 0))
                        lock (sync) { portFailure = true; }
                };
                child.Exited += delegate(object sender, EventArgs args)
                {
                    ready.Set();
                    if (!StopRequested) { Failed = true; Log("RUNTIME_EXITED"); }
                    EventHandler handler = Exited;
                    if (handler != null) handler(this, EventArgs.Empty);
                };
                lock (sync)
                {
                    if (StopRequested) throw new OperationCanceledException("Desktop startup was cancelled.");
                    if (!child.Start()) throw new InvalidOperationException("Runtime process was not started.");
                    child.BeginOutputReadLine();
                    child.BeginErrorReadLine();
                }
                Stopwatch deadline = Stopwatch.StartNew();
                while (deadline.ElapsedMilliseconds < 20000)
                {
                    ready.WaitOne(100);
                    if (child.HasExited)
                    {
                        child.WaitForExit();
                        lock (sync) { if (portFailure) throw new PortUnavailableException(port, null); }
                        throw new InvalidOperationException("Runtime exited during startup.");
                    }
                    ReadyInfo candidate;
                    lock (sync) { candidate = observed; if (readinessFailure != null) throw new InvalidDataException(readinessFailure); }
                    if (candidate != null)
                    {
                        if (candidate.pid != child.Id || candidate.type != "local-persistent" || (candidate.bind != null && candidate.bind != bind) || !String.Equals(Program.NormalizePath(candidate.dataDir), options.DataDir, StringComparison.OrdinalIgnoreCase) || !Regex.IsMatch(candidate.url ?? "", "^http://127\\.0\\.0\\.1:[0-9]{1,5}$"))
                            throw new InvalidDataException("Runtime readiness did not match its owner.");
                        Uri address = new Uri(candidate.url);
                        if (address.Port != port) throw new InvalidDataException("Runtime port does not match the selected server port.");
                        VerifyHealth(candidate.url, Version);
                        Url = candidate.url;
                        Log("READY " + Version);
                        return;
                    }
                }
                throw new TimeoutException("Runtime startup timed out.");
            }
            catch (Exception error)
            {
                Failed = true;
                Log("STARTUP_FAILED " + error.GetType().Name);
                Stop();
                throw;
            }
            finally { startupDone.Set(); }
        }

        private void OnOutput(object sender, DataReceivedEventArgs args)
        {
            if (String.IsNullOrEmpty(args.Data) || args.Data.Length > 65536 || args.Data[0] != '{') return;
            try
            {
                ReadyInfo value = Program.Json.Deserialize<ReadyInfo>(args.Data);
                if (value == null || value.url == null) return;
                lock (sync) { if (observed == null) observed = value; }
                ready.Set();
            }
            catch { lock (sync) { readinessFailure = "Malformed runtime readiness."; } ready.Set(); }
        }

        private static void VerifyHealth(string url, string version)
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url + "/api/health");
            request.Method = "GET";
            request.Proxy = null;
            request.AllowAutoRedirect = false;
            request.Timeout = 3000;
            request.ReadWriteTimeout = 3000;
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            {
                if (response.StatusCode != HttpStatusCode.OK || response.ContentLength > 65536) throw new InvalidDataException("Runtime health is unavailable.");
                using (Stream input = response.GetResponseStream())
                using (MemoryStream buffer = new MemoryStream())
                {
                    byte[] block = new byte[4096];
                    int read;
                    while ((read = input.Read(block, 0, block.Length)) > 0)
                    {
                        if (buffer.Length + read > 65536) throw new InvalidDataException("Runtime health is too large.");
                        buffer.Write(block, 0, read);
                    }
                    HealthInfo health = Program.Json.Deserialize<HealthInfo>(Encoding.UTF8.GetString(buffer.ToArray()));
                    if (health == null || !health.ok || health.mode != "local-persistent" || health.version != version) throw new InvalidDataException("Runtime health does not match this release.");
                }
            }
        }

        private static string Quote(string value)
        {
            // Win32 argument quoting, including quotes and a final backslash.
            StringBuilder result = new StringBuilder("\"");
            int slashes = 0;
            foreach (char character in value)
            {
                if (character == '\\') { slashes++; continue; }
                if (character == '"') result.Append('\\', slashes * 2 + 1).Append('"');
                else result.Append('\\', slashes).Append(character);
                slashes = 0;
            }
            return result.Append('\\', slashes * 2).Append('"').ToString();
        }

        public void OpenBrowser()
        {
            if (Url == null || options.NoBrowser || StopRequested) return;
            try { Process.Start(new ProcessStartInfo(Url) { UseShellExecute = true }); }
            catch { MessageBox.Show(Program.Text(options, "مرورگر باز نشد. این نشانی را در مرورگر وارد کنید:\n", "The browser could not open. Enter this address in your browser:\n") + Url, Program.Product, MessageBoxButtons.OK, MessageBoxIcon.Information); }
        }

        public void OpenDataFolder()
        {
            try { Process.Start(new ProcessStartInfo(options.DataDir) { UseShellExecute = true }); }
            catch { MessageBox.Show(Program.Text(options, "پوشه داده‌ها باز نشد.", "The data folder could not open."), Program.Product, MessageBoxButtons.OK, MessageBoxIcon.Information); }
        }

        public void Stop()
        {
            if (Interlocked.Exchange(ref stopOnce, 1) != 0) return;
            Process owned;
            lock (sync) { owned = child; }
            if (owned == null) return;
            try
            {
                if (!owned.HasExited)
                {
                    try { owned.StandardInput.WriteLine("stop"); owned.StandardInput.Flush(); owned.StandardInput.Close(); } catch (IOException) { }
                    if (!owned.WaitForExit(6000))
                    {
                        // This is the original Process object, never a PID discovered from disk.
                        owned.Kill();
                        owned.WaitForExit(3000);
                        Log("OWNED_RUNTIME_FORCED_STOP");
                    }
                }
                Log("STOPPED");
            }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { Log("STOP_INCOMPLETE"); Failed = true; }
        }

        public void WaitForExit() { if (child != null) child.WaitForExit(); }

        private void Log(string message)
        {
            if (logPath == null) return;
            try
            {
                lock (sync)
                {
                    if (File.Exists(logPath) && new FileInfo(logPath).Length > 1024 * 1024)
                    {
                        string previous = logPath + ".previous";
                        if (File.Exists(previous)) File.Delete(previous);
                        File.Move(logPath, previous);
                    }
                    File.AppendAllText(logPath, DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture) + " " + message + Environment.NewLine, new UTF8Encoding(false));
                }
            }
            catch { /* A log failure must not delete or block office records. */ }
        }

        public void Dispose()
        {
            bool started;
            lock (sync)
            {
                if (disposed != 0) return;
                disposed = 1;
                started = startEntered != 0;
            }
            Stop();
            // Do not dispose synchronization objects still owned by a stalled startup.
            if (started && !startupDone.WaitOne(22000)) return;
            if (child != null)
            {
                try { if (child.HasExited) child.WaitForExit(); } catch (InvalidOperationException) { }
                child.Dispose();
            }
            ready.Dispose();
            startupDone.Dispose();
        }
    }

    internal sealed class TrayContext : ApplicationContext
    {
        private readonly Options options;
        private readonly RuntimeHost host;
        private readonly EventWaitHandle openSignal;
        private readonly Form dispatch;
        private readonly NotifyIcon tray;
        private readonly ContextMenuStrip menu;
        private readonly ToolStripMenuItem open;
        private readonly System.Windows.Forms.Timer signalTimer;
        private bool quitting;
        private bool disposed;

        public TrayContext(Options options, RuntimeHost host, EventWaitHandle openSignal)
        {
            this.options = options;
            this.host = host;
            this.openSignal = openSignal;
            dispatch = new Form();
            dispatch.ShowInTaskbar = false;
            dispatch.FormBorderStyle = FormBorderStyle.None;
            dispatch.Opacity = 0;
            IntPtr handle = dispatch.Handle;
            menu = new ContextMenuStrip();
            menu.RightToLeft = options.Persian ? RightToLeft.Yes : RightToLeft.No;
            open = new ToolStripMenuItem(Program.Text(options, "بازکردن برنامه", "Open application"));
            open.Enabled = false;
            open.Click += delegate { host.OpenBrowser(); };
            menu.Items.Add(open);
            ToolStripMenuItem data = new ToolStripMenuItem(Program.Text(options, "پوشه اطلاعات دفتر", "Office data folder"));
            data.Click += delegate { host.OpenDataFolder(); };
            menu.Items.Add(data);
            menu.Items.Add(new ToolStripSeparator());
            ToolStripMenuItem quit = new ToolStripMenuItem(Program.Text(options, "بستن کامل برنامه", "Quit application"));
            quit.Click += delegate { Quit(true); };
            menu.Items.Add(quit);
            tray = new NotifyIcon();
            try { tray.Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { tray.Icon = SystemIcons.Application; }
            if (tray.Icon == null) tray.Icon = SystemIcons.Application;
            tray.Text = Program.Product + " — " + Program.Text(options, "در حال اجرا", "Starting");
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { host.OpenBrowser(); };
            tray.Visible = true;
            signalTimer = new System.Windows.Forms.Timer();
            signalTimer.Interval = 400;
            signalTimer.Tick += delegate { if (openSignal.WaitOne(0) && host.Url != null) host.OpenBrowser(); };
            signalTimer.Start();
            host.Exited += OnRuntimeExit;
            SystemEvents.SessionEnding += OnSessionEnding;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    host.Start();
                    Dispatch(delegate
                    {
                        if (quitting) return;
                        tray.Text = Program.Product;
                        open.Enabled = true;
                        host.OpenBrowser();
                    });
                }
                catch (Exception startupError) { Dispatch(delegate { if (!quitting) { MessageBox.Show(Program.StartupMessage(options, startupError), Program.Product, MessageBoxButtons.OK, MessageBoxIcon.Error); Quit(false); } }); }
            });
        }

        private void Dispatch(MethodInvoker action)
        {
            try { if (!disposed && !dispatch.IsDisposed) dispatch.BeginInvoke(action); }
            catch (InvalidOperationException) { }
        }

        private void OnRuntimeExit(object sender, EventArgs args)
        {
            Dispatch(delegate
            {
                // Startup failures are reported by Start's catch, with port guidance.
                if (quitting || host.StopRequested || host.Url == null) return;
                open.Enabled = false;
                MessageBox.Show(Program.Text(options, "اجرای برنامه متوقف شد. برای ادامه آن را دوباره باز کنید. اطلاعات ذخیره‌شده دفتر حفظ شده است.", "The application stopped. Open it again to continue. Saved office records are preserved."), Program.Product, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Quit(false);
            });
        }

        private void OnSessionEnding(object sender, SessionEndingEventArgs args) { host.Stop(); }

        private void Quit(bool confirm)
        {
            if (quitting) return;
            if (confirm && MessageBox.Show(Program.Text(options, "برنامه کاملاً بسته شود؟ صفحه‌های باز تا اجرای دوباره به دفتر دسترسی ندارند. ابتدا تغییرات فرم‌ها را ذخیره کنید.", "Quit the application? Open pages cannot access the office until you start it again. Save any unfinished forms first."), Program.Product, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            quitting = true;
            open.Enabled = false;
            signalTimer.Stop();
            host.Stop();
            tray.Visible = false;
            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !disposed)
            {
                disposed = true;
                SystemEvents.SessionEnding -= OnSessionEnding;
                host.Exited -= OnRuntimeExit;
                signalTimer.Dispose();
                tray.Visible = false;
                if (tray.Icon != null && tray.Icon != SystemIcons.Application) tray.Icon.Dispose();
                tray.Dispose();
                menu.Dispose();
                dispatch.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
