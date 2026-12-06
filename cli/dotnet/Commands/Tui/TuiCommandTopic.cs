using System.CommandLine;
using Cli.Tui;
using Cli.Views;

namespace Cli.Commands.Tui;

internal sealed class TuiCommandTopic(
    ITuiLauncher tui,
    LauncherSelection selection,
    Func<string[], CancellationToken, Task<int>> invokeCommand
) : ICommandTopic
{
    public string Name => "tui";
    public string Description => "Open the interactive CLI command launcher";
    public bool IsTui => true;

    public Command Build()
    {
        var topic = new Command(Name, Description);
        topic.SetAction(async (_, cancellationToken) =>
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                selection.Selected = null;
                var exitCode = await tui.RunAsync<CommandLauncherView>(cancellationToken).ConfigureAwait(false);
                if (exitCode != 0 || selection.Selected is null)
                {
                    return exitCode;
                }

                var chosen = selection.Selected;
                selection.Selected = null;
                var cmdExitCode = await invokeCommand(chosen.Args, cancellationToken).ConfigureAwait(false);

                // TUI commands return to the root launcher on Esc; CLI commands exit so output stays visible.
                if (!chosen.IsTui || cmdExitCode != 0)
                {
                    return cmdExitCode;
                }
            }

            return 0;
        });
        return topic;
    }

    public IReadOnlyList<CommandDescriptor> GetDescriptors() =>
    [
        new("tui", Description, ["tui"], IsTui: true),
    ];
}
