using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
internal static class CreateIcon {
    static void Main(string[] args) {
        int[] sizes = {16,32,48,64,128,256}; var frames = new List<byte[]>();
        foreach (int size in sizes) using (var bitmap = new Bitmap(size,size)) using (Graphics g = Graphics.FromImage(bitmap)) {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.ScaleTransform(size/256f,size/256f); g.Clear(Color.Transparent);
            using (var shape = new GraphicsPath()) using (var bg = new SolidBrush(Color.FromArgb(12,31,55))) using (var blue = new Pen(Color.FromArgb(97,206,250),11)) using (var white = new Pen(Color.FromArgb(230,241,250),8)) using (var green = new Pen(Color.FromArgb(77,221,179),12)) {
                shape.AddArc(8,8,52,52,180,90); shape.AddArc(196,8,52,52,270,90); shape.AddArc(196,196,52,52,0,90); shape.AddArc(8,196,52,52,90,90); shape.CloseFigure(); g.FillPath(bg,shape);
                blue.StartCap=blue.EndCap=white.StartCap=white.EndCap=green.StartCap=green.EndCap=LineCap.Round;
                g.DrawLines(blue,new PointF[]{new PointF(48,103),new PointF(128,49),new PointF(208,103)});
                g.DrawLines(blue,new PointF[]{new PointF(66,113),new PointF(66,207),new PointF(190,207),new PointF(190,113)});
                g.DrawLine(white,91,126,139,126); g.DrawLine(white,91,149,127,149); g.DrawLines(green,new PointF[]{new PointF(119,174),new PointF(138,191),new PointF(168,158)});
            }
            using (var stream = new MemoryStream()) { bitmap.Save(stream,ImageFormat.Png); frames.Add(stream.ToArray()); }
        }
        using (var writer = new BinaryWriter(File.Create(args[0]))) {
            writer.Write((ushort)0);writer.Write((ushort)1);writer.Write((ushort)sizes.Length); int offset=6+16*sizes.Length;
            for(int i=0;i<sizes.Length;i++) { byte s=(byte)(sizes[i]==256?0:sizes[i]);writer.Write(s);writer.Write(s);writer.Write((byte)0);writer.Write((byte)0);writer.Write((ushort)1);writer.Write((ushort)32);writer.Write((uint)frames[i].Length);writer.Write((uint)offset);offset+=frames[i].Length; }
            foreach(byte[] frame in frames)writer.Write(frame);
        }
    }
}
