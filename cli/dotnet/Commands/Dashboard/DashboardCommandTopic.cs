using System.CommandLine;
using Cli.Tui;
using Cli.Views;

namespace Cli.Commands.Dashboard;

internal sealed class DashboardCommandTopic(ITuiLauncher tui) : ICommandTopic
{
    public string Name => "dashboard";
    public string Description => "Open the interactive system dashboard TUI";
    public bool IsTui => true;

    public Command Build()
    {
        var topic = new Command(Name, Description);
        topic.SetAction(async (_, cancellationToken) =>
            await tui.RunAsync<DashboardView>(cancellationToken).ConfigureAwait(false));
        return topic;
    }

    public IReadOnlyList<CommandDescriptor> GetDescriptors() =>
    [
        new("dashboard", Description, ["dashboard"], IsTui: true),
    ];
}
