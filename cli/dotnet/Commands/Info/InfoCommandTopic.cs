using System.CommandLine;

namespace Cli.Commands.Info;

internal sealed class InfoCommandTopic(
    RuntimeCommand runtimeCommand,
    EnvCommand envCommand
) : ICommandTopic
{
    public string Name => "info";
    public string Description => "Inspect runtime and environment information";
    public bool IsTui => false;

    public Command Build()
    {
        var topic = new Command(Name, Description);
        topic.SetAction(_ => runtimeCommand.Execute());
        topic.Subcommands.Add(runtimeCommand.Build());
        topic.Subcommands.Add(envCommand.Build());
        return topic;
    }

    public IReadOnlyList<CommandDescriptor> GetDescriptors() =>
    [
        new("info runtime", RuntimeCommand.CommandDescription, ["info", "runtime"], Preview: c => runtimeCommand.Execute(c)),
        new("info env", EnvCommand.CommandDescription, ["info", "env"], Preview: c => envCommand.Execute(null, c)),
    ];
}
