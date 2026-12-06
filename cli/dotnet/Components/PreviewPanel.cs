using System.Collections.ObjectModel;
using Cli.Tui;
using Terminal.Gui.ViewBase;
using Terminal.Gui.Views;

namespace Cli.Components;

internal sealed class PreviewPanel : FrameView
{
    private readonly ListView _listView;

    public PreviewPanel(string title = "Output Preview")
    {
        Title = title;
        SetScheme(TuiTheme.Panel);

        _listView = new ListView
        {
            X = 0,
            Y = 0,
            Width = Dim.Fill(),
            Height = Dim.Fill(),
        };
        _listView.SetScheme(TuiTheme.Panel);
        Add(_listView);
    }

    public string Content
    {
        set
        {
            var lines = value.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');
            _listView.SetSource(new ObservableCollection<string>(lines));
            if (lines.Length > 0)
            {
                _listView.SelectedItem = 0;
            }
        }
    }

    public int ContentWidth => Math.Max(40, Viewport.Width > 2 ? Viewport.Width - 2 : 70);
}
