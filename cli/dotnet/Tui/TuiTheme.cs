using Terminal.Gui.Drawing;
using Attribute = Terminal.Gui.Drawing.Attribute;

namespace Cli.Tui;

internal static class TuiTheme
{
    private static readonly Color BgBase = new(18, 22, 31);
    private static readonly Color BgSurface = new(26, 32, 46);
    private static readonly Color BgAccent = new(45, 79, 124);
    private static readonly Color BgBar = new(14, 17, 24);

    private static readonly Color FgPrimary = new(226, 232, 240);
    private static readonly Color FgCyan = new(56, 189, 248);
    private static readonly Color FgPurple = new(192, 132, 252);
    private static readonly Color FgGold = new(250, 204, 21);
    private static readonly Color FgMuted = new(148, 163, 184);

    public static Scheme Window { get; } = new()
    {
        Normal = new Attribute(FgPrimary, BgBase),
        Focus = new Attribute(FgCyan, BgBase),
        HotNormal = new Attribute(FgGold, BgBase),
        HotFocus = new Attribute(FgGold, BgAccent),
        Active = new Attribute(FgCyan, BgBase),
        Disabled = new Attribute(FgMuted, BgBase),
    };

    public static Scheme Panel { get; } = new()
    {
        Normal = new Attribute(FgPrimary, BgSurface),
        Focus = new Attribute(FgCyan, BgSurface),
        HotNormal = new Attribute(FgPurple, BgSurface),
        HotFocus = new Attribute(FgGold, BgAccent),
        Active = new Attribute(FgCyan, BgSurface),
        Disabled = new Attribute(FgMuted, BgSurface),
    };

    public static Scheme List { get; } = new()
    {
        Normal = new Attribute(FgPrimary, BgSurface),
        Focus = new Attribute(FgGold, BgAccent),
        HotNormal = new Attribute(FgCyan, BgSurface),
        HotFocus = new Attribute(FgGold, BgAccent),
        Active = new Attribute(FgCyan, BgSurface),
        Disabled = new Attribute(FgMuted, BgSurface),
    };

    public static Scheme KeyHints { get; } = new()
    {
        Normal = new Attribute(FgCyan, BgBar),
        Focus = new Attribute(FgGold, BgBar),
        HotNormal = new Attribute(FgGold, BgBar),
        HotFocus = new Attribute(FgGold, BgBar),
        Active = new Attribute(FgCyan, BgBar),
        Disabled = new Attribute(FgMuted, BgBar),
    };
}
