using Terminal.Gui.Views;

namespace Cli.Tui;

internal interface ITuiLauncher
{
    Task<int> RunAsync<TWindow>(CancellationToken cancellationToken = default)
        where TWindow : Window;
}
