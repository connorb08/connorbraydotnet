using System.CommandLine;
using Spectre.Console;

namespace Cli.Commands;

internal sealed record CommandDescriptor(
    string Path,
    string Description,
    string[] Args,
    bool IsTui = false,
    Action<IAnsiConsole>? Preview = null
);

internal interface ICommandTopic
{
    string Name { get; }
    string Description { get; }
    bool IsTui { get; }
    Command Build();
    IReadOnlyList<CommandDescriptor> GetDescriptors();
}
