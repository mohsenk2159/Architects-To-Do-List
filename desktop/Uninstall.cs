// Compile with Setup.cs and /main:OfficeWorkspace.UninstallProgram. Keeps all office data.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Architect’s To-Do List")]
[assembly: AssemblyDescription("Offline architecture office installer and uninstaller")]
[assembly: AssemblyCompany("Mohsen Karami")]
[assembly: AssemblyProduct("Architect’s To-Do List")]
[assembly: AssemblyCopyright("Copyright © 2026 Mohsen Karami")]
[assembly: AssemblyVersion("1.8.5.0")]
[assembly: AssemblyFileVersion("1.8.5.0")]

namespace OfficeWorkspace
{
    internal static class UninstallProgram
    {
        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = args.Contains("--silent");
            try
            {
                if (args.Length == 2 && args[0] == "--internal-request") return CompleteInternal(args[1]);
                Options options = Options.Parse(args, false); Dictionary<string, object> state = PackageCommon.ReadInstall(options.Root);
                PackageCommon.Require(PackageCommon.EqualPath(PackageCommon.Text(state, "dataDir"), options.Data), "The requested office data directory does not match this installation.");
                if (!silent && MessageBox.Show("برنامه از ویندوز حذف می‌شود. تمام اطلاعات دفتر، اسناد و پشتیبان‌ها باقی می‌مانند.\n\nRemove " + PackageCommon.ProductName + "? All office data and backups will be kept.", PackageCommon.ProductName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
                string self = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
                if (PackageCommon.Under(self, options.Root)) return DelegateFromTemporary(options, self);
                Uninstall(options); if (!silent) MessageBox.Show("برنامه حذف شد؛ اطلاعات دفتر محفوظ است.\nApplication removed. Office data was kept.", PackageCommon.ProductName, MessageBoxButtons.OK, MessageBoxIcon.Information); return 0;
            }
            catch (Exception error) { if (silent) PackageCommon.Emit(new { ok = false, error = error.Message }); else MessageBox.Show(error.Message, PackageCommon.ProductName, MessageBoxButtons.OK, MessageBoxIcon.Error); return 1; }
        }
        private static int DelegateFromTemporary(Options options, string self)
        {
            // Windows cannot remove the image of a running program. A verified temporary copy
            // performs the same manifest-bound cleanup after this installed process exits.
            string temporary = Path.Combine(Path.GetTempPath(), "OfficeWorkspace-uninstall-" + Guid.NewGuid().ToString("N")); PackageCommon.NoReparse(temporary); Directory.CreateDirectory(temporary);
            string copy = Path.Combine(temporary, "Uninstall.exe"), request = Path.Combine(temporary, "request.json"); File.Copy(self, copy, false);
            PackageCommon.AtomicJson(request, new { format = "office-workspace-uninstall-request", root = options.Root, data = options.Data, parentPid = Process.GetCurrentProcess().Id, imageSha256 = PackageCommon.ShaFile(self), silent = options.Silent, diagnostics = options.Diagnostics, noShortcuts = options.NoShortcuts, noRegistry = options.NoRegistry });
            Process.Start(new ProcessStartInfo(copy, "--internal-request \"" + request + "\"") { UseShellExecute = false, CreateNoWindow = options.Silent, WindowStyle = options.Silent ? ProcessWindowStyle.Hidden : ProcessWindowStyle.Normal }); return 0;
        }
        private static int CompleteInternal(string request)
        {
            string self = Path.GetFullPath(Assembly.GetExecutingAssembly().Location), tempRoot = PackageCommon.Full(Path.GetTempPath()), directory = Path.GetDirectoryName(self);
            PackageCommon.Require(PackageCommon.Under(directory, tempRoot) && System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(directory), "^OfficeWorkspace-uninstall-[a-f0-9]{32}$") && PackageCommon.EqualPath(request, Path.Combine(directory, "request.json")), "The uninstall handoff is invalid.");
            Dictionary<string, object> record = PackageCommon.ReadObject(request); PackageCommon.Require(PackageCommon.Text(record, "format") == "office-workspace-uninstall-request" && PackageCommon.ShaFile(self) == PackageCommon.Text(record, "imageSha256"), "The uninstall handoff image changed.");
            Options options = new Options { Root = PackageCommon.Full(PackageCommon.Text(record, "root")), Data = PackageCommon.Full(PackageCommon.Text(record, "data")), Silent = Convert.ToBoolean(record["silent"]), Diagnostics = Convert.ToBoolean(record["diagnostics"]), NoShortcuts = Convert.ToBoolean(record["noShortcuts"]), NoRegistry = Convert.ToBoolean(record["noRegistry"]) };
            PackageCommon.ValidateLayout(options.Root, options.Data); PackageCommon.Require(PackageCommon.ShaFile(Path.Combine(options.Root, "Uninstall.exe")) == PackageCommon.ShaFile(self), "The installed uninstaller differs from this handoff.");
            try { using (Process parent = Process.GetProcessById(Convert.ToInt32(record["parentPid"]))) PackageCommon.Require(parent.WaitForExit(15000), "The original uninstaller has not exited."); } catch (ArgumentException) { }
            try { Uninstall(options); if (!options.Silent) MessageBox.Show("برنامه حذف شد؛ اطلاعات دفتر محفوظ است.\nApplication removed. Office data was kept.", PackageCommon.ProductName, MessageBoxButtons.OK, MessageBoxIcon.Information); return 0; }
            finally { if (File.Exists(request)) File.Delete(request); }
        }
        internal static void Uninstall(Options options)
        {
            Mutex mutex = null; string root = options.Root; int changedRetained = 0, unknownRetained = 0;
            try
            {
                mutex = PackageCommon.Acquire(options.Data); Dictionary<string, object> state = PackageCommon.ReadInstall(root); PackageCommon.Require(PackageCommon.EqualPath(PackageCommon.Text(state, "dataDir"), options.Data), "The installation data directory changed.");
                string[] releases = PackageCommon.ArrayValue(state, "releases").Cast<string>().ToArray(); PackageCommon.ValidatePointer(PackageCommon.ReadObject(Path.Combine(root, "current.json")), root, releases);
                List<string> ownedDelete = new List<string>();
                foreach (string release in releases)
                {
                    string releaseRoot = Path.Combine(root, "versions", release); PackageCommon.NoReparse(releaseRoot); if (!Directory.Exists(releaseRoot)) continue;
                    string manifestPath = Path.Combine(releaseRoot, "release-manifest.json"); Dictionary<string, object> manifest = PackageCommon.ReadObject(manifestPath); PackageCommon.Require(PackageCommon.Text(manifest, "releaseId") == release, "An installed release manifest has the wrong identity.");
                    Dictionary<string, PackageFile> expected = PackageCommon.ManifestFiles(manifest);
                    HashSet<string> recognized = new HashSet<string>(StringComparer.OrdinalIgnoreCase); recognized.Add(Path.GetFullPath(manifestPath));
                    foreach (PackageFile file in expected.Values.Where(f => !PackageCommon.RootFile(f.Path)))
                    {
                        string target = PackageCommon.FilePath(releaseRoot, file.Path); recognized.Add(target);
                        if (!File.Exists(target)) continue; if (new FileInfo(target).Length == file.Size && PackageCommon.ShaFile(target) == file.Sha256) ownedDelete.Add(target); else changedRetained++;
                    }
                    // Do not follow reparse points, and do not remove user-added files.
                    foreach (string file in Inventory(releaseRoot)) if (!recognized.Contains(file)) unknownRetained++;
                    ownedDelete.Add(manifestPath);
                }
                foreach (object item in PackageCommon.ArrayValue(state, "rootFiles"))
                {
                    Dictionary<string, object> entry = PackageCommon.Object(item); string relative = PackageCommon.Text(entry, "path"); PackageCommon.Require(PackageCommon.RootFile(relative), "The root cleanup inventory is invalid.");
                    string file = PackageCommon.FilePath(root, relative); if (!File.Exists(file)) continue;
                    if (new FileInfo(file).Length == Convert.ToInt64(entry["size"]) && PackageCommon.ShaFile(file) == PackageCommon.Text(entry, "sha256")) ownedDelete.Add(file); else changedRetained++;
                }
                if (!options.NoRegistry)
                {
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(PackageCommon.RegistryPath))
                    {
                        if (key != null) PackageCommon.Require(PackageCommon.EqualPath(Convert.ToString(key.GetValue("InstallLocation")), root), "The Windows uninstall entry belongs to another installation.");
                    }
                }
                string settingsPath = Path.Combine(root, "desktop-settings.json"); if (File.Exists(settingsPath)) { int savedPort; try { if (PackageCommon.TrySettingsPort(root, out savedPort)) ownedDelete.Add(settingsPath); } catch (InvalidOperationException) { unknownRetained++; } }
                // Preflight all removals before changing anything. No recursive file deletion.
                foreach (string file in ownedDelete) { PackageCommon.Require(PackageCommon.Under(file, root), "Refused cleanup outside the installation folder."); PackageCommon.NoReparse(file); }
                if (!options.NoShortcuts) foreach (string shortcut in PackageCommon.ShortcutPaths()) if (PackageCommon.ShortcutOwned(shortcut, root)) File.Delete(shortcut);
                foreach (string file in ownedDelete) if (File.Exists(file)) File.Delete(file);
                if (!options.NoRegistry) Registry.CurrentUser.DeleteSubKeyTree(PackageCommon.RegistryPath, false);
                File.Delete(Path.Combine(root, "current.json")); File.Delete(Path.Combine(root, "install-state.json")); PackageCommon.RemoveEmptyDirectories(root);
                if (options.Silent) PackageCommon.Emit(new { ok = true, action = "uninstalled", dataPreserved = true, changedFilesRetained = changedRetained, unknownFilesRetained = unknownRetained });
            }
            finally { PackageCommon.Release(mutex); }
        }
        private static IEnumerable<string> Inventory(string root)
        {
            PackageCommon.NoReparse(root); foreach (string file in Directory.GetFiles(root)) { PackageCommon.NoReparse(file); yield return Path.GetFullPath(file); }
            foreach (string directory in Directory.GetDirectories(root)) { PackageCommon.NoReparse(directory); foreach (string file in Inventory(directory)) yield return file; }
        }
    }
}
