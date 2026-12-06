using Cli.Tui;
using Terminal.Gui.ViewBase;
using Terminal.Gui.Views;

namespace Cli.Components;

internal sealed class DetailPanel : FrameView
{
    private readonly Label _body;

    public DetailPanel(string title)
    {
        Title = title;
        SetScheme(TuiTheme.Panel);
        _body = new Label
        {
            X = 1,
            Y = 1,
            Width = Dim.Fill(1),
            Height = Dim.Fill(1),
            Text = string.Empty,
        };
        Add(_body);
    }

    public string BodyText
    {
        get => _body.Text;
        set => _body.Text = value;
    }
}
