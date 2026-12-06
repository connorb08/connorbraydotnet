using Cli.Tui;
using Terminal.Gui.ViewBase;
using Terminal.Gui.Views;

namespace Cli.Components;

internal sealed class KeyHintsBar : View
{
    public KeyHintsBar(params (string Key, string Label)[] hints)
    {
        X = 0;
        Y = Pos.AnchorEnd(1);
        Width = Dim.Fill();
        Height = 1;
        SetScheme(TuiTheme.KeyHints);

        var formatted = string.Join("   ", hints.Select(h => $"[{h.Key}] {h.Label}"));
        Add(new Label
        {
            Text = formatted,
            X = 1,
            Y = 0,
            Width = Dim.Fill(1),
            Height = 1,
        });
    }
}
