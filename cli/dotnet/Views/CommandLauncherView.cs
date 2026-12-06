using System.Collections.ObjectModel;
using Cli.Commands;
using Cli.Components;
using Cli.Tui;
using Spectre.Console;
using Terminal.Gui.Input;
using Terminal.Gui.ViewBase;
using Terminal.Gui.Views;

namespace Cli.Views;

internal sealed class LauncherSelection
{
    public CommandDescriptor? Selected { get; set; }
    public int LastTopicIndex { get; set; }
}

internal sealed class CommandLauncherView : Window
{
    private readonly List<ICommandTopic> _topics;
    private readonly ListView _topicList;
    private readonly FrameView _subcommandFrame;
    private readonly ListView _subcommandList;
    private readonly DetailPanel _details;
    private readonly PreviewPanel _preview;
    private readonly LauncherSelection _selection;

    private List<CommandDescriptor> _currentSubcommands = [];
    private CancellationTokenSource? _previewCts;

    public CommandLauncherView(
        IEnumerable<ICommandTopic> topics,
        LauncherSelection selection
    )
    {
        _selection = selection;
        _topics = topics
            .Where(t => !string.Equals(t.Name, "tui", StringComparison.OrdinalIgnoreCase))
            .OrderBy(t => t.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        Title = "CLI Command Launcher";
        SetScheme(TuiTheme.Window);

        var topicFrame = new FrameView
        {
            Title = "Topics",
            X = 0,
            Y = 0,
            Width = Dim.Percent(24),
            Height = Dim.Fill(1),
        };
        topicFrame.SetScheme(TuiTheme.Panel);

        _topicList = new ListView
        {
            X = 0,
            Y = 0,
            Width = Dim.Fill(),
            Height = Dim.Fill(),
        };
        _topicList.SetScheme(TuiTheme.List);
        _topicList.SetSource(new ObservableCollection<string>(
            _topics.Select(t => t.IsTui ? $"{t.Name} [TUI]" : t.Name)
        ));
        topicFrame.Add(_topicList);

        _subcommandFrame = new FrameView
        {
            Title = "Subcommands",
            X = Pos.Right(topicFrame),
            Y = 0,
            Width = Dim.Percent(24),
            Height = Dim.Fill(1),
            Visible = false,
        };
        _subcommandFrame.SetScheme(TuiTheme.Panel);

        _subcommandList = new ListView
        {
            X = 0,
            Y = 0,
            Width = Dim.Fill(),
            Height = Dim.Fill(),
        };
        _subcommandList.SetScheme(TuiTheme.List);
        _subcommandFrame.Add(_subcommandList);

        _details = new DetailPanel("Details")
        {
            X = Pos.Right(topicFrame),
            Y = 0,
            Width = Dim.Fill(),
            Height = 7,
        };

        _preview = new PreviewPanel("Output Preview")
        {
            X = Pos.Right(topicFrame),
            Y = Pos.Bottom(_details),
            Width = Dim.Fill(),
            Height = Dim.Fill(1),
        };

        var hints = new KeyHintsBar(
            ("Up/Down", "Navigate"),
            ("Left/Right/Tab", "Switch Pane"),
            ("Enter", "Run"),
            ("Esc", "Quit")
        );

        _topicList.ValueChanged += (_, args) =>
        {
            if (args.NewValue is int index && index >= 0 && index < _topics.Count)
            {
                _selection.LastTopicIndex = index;
                SelectTopic(_topics[index], topicFrame);
            }
        };

        _topicList.Accepted += (_, _) =>
        {
            var index = _topicList.SelectedItem ?? -1;
            if (index < 0 || index >= _topics.Count)
            {
                return;
            }

            if (_subcommandFrame.Visible && _currentSubcommands.Count > 0)
            {
                _subcommandList.SetFocus();
                return;
            }

            var descriptors = _topics[index].GetDescriptors();
            if (descriptors.Count > 0)
            {
                _selection.Selected = descriptors[0];
                App?.RequestStop();
            }
        };

        _topicList.KeyDown += (_, key) =>
        {
            if (key == Key.CursorRight && _subcommandFrame.Visible)
            {
                _subcommandList.SetFocus();
                key.Handled = true;
            }
        };

        _subcommandList.ValueChanged += (_, args) =>
        {
            if (args.NewValue is int index && index >= 0 && index < _currentSubcommands.Count)
            {
                ShowDescriptor(_currentSubcommands[index]);
            }
        };

        _subcommandList.Accepted += (_, _) =>
        {
            var index = _subcommandList.SelectedItem ?? -1;
            if (index >= 0 && index < _currentSubcommands.Count)
            {
                _selection.Selected = _currentSubcommands[index];
                App?.RequestStop();
            }
        };

        _subcommandList.KeyDown += (_, key) =>
        {
            if (key == Key.CursorLeft)
            {
                _topicList.SetFocus();
                key.Handled = true;
            }
        };

        Add(topicFrame, _subcommandFrame, _details, _preview, hints);

        if (_topics.Count > 0)
        {
            var initialIndex = Math.Clamp(_selection.LastTopicIndex, 0, _topics.Count - 1);
            _topicList.SelectedItem = initialIndex;
            SelectTopic(_topics[initialIndex], topicFrame);
        }
        else
        {
            _details.BodyText = "No topics registered.";
            _preview.Content = string.Empty;
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            var cts = Interlocked.Exchange(ref _previewCts, null);
            cts?.Cancel();
            cts?.Dispose();
        }

        base.Dispose(disposing);
    }

    private void SelectTopic(ICommandTopic topic, FrameView topicFrame)
    {
        var descriptors = topic.GetDescriptors();
        var hasSubcommands = descriptors.Count > 1 || (descriptors.Count == 1 && descriptors[0].Args.Length > 1);

        if (hasSubcommands)
        {
            _currentSubcommands = descriptors.ToList();
            _subcommandFrame.Title = $"{topic.Name} Subcommands";
            _subcommandFrame.Visible = true;
            _subcommandList.SetSource(new ObservableCollection<string>(
                _currentSubcommands.Select(d => FormatSubcommandLabel(topic.Name, d))
            ));
            _subcommandList.SelectedItem = 0;

            _details.X = Pos.Right(_subcommandFrame);
            _preview.X = Pos.Right(_subcommandFrame);

            ShowDescriptor(_currentSubcommands[0]);
        }
        else
        {
            _currentSubcommands = [];
            _subcommandFrame.Visible = false;
            _details.X = Pos.Right(topicFrame);
            _preview.X = Pos.Right(topicFrame);

            if (descriptors.Count == 1)
            {
                ShowDescriptor(descriptors[0]);
            }
            else
            {
                ShowDescriptor(new CommandDescriptor(topic.Name, topic.Description, [topic.Name], topic.IsTui));
            }
        }
    }

    private static string FormatSubcommandLabel(string topicName, CommandDescriptor descriptor)
    {
        var prefix = topicName + " ";
        var shortName = descriptor.Path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
            ? descriptor.Path[prefix.Length..]
            : descriptor.Path;
        return descriptor.IsTui ? $"{shortName} [TUI]" : shortName;
    }

    private void ShowDescriptor(CommandDescriptor descriptor)
    {
        var mode = descriptor.IsTui ? "Interactive TUI" : "CLI output";
        _details.BodyText =
            $"Command:     cli {descriptor.Path}\n" +
            $"Mode:        {mode}\n" +
            $"Description: {descriptor.Description}";

        var prev = Interlocked.Exchange(ref _previewCts, null);
        prev?.Cancel();
        prev?.Dispose();

        if (descriptor.Preview is null)
        {
            _preview.Title = descriptor.IsTui ? "Interactive View" : "Output Preview";
            _preview.Content = descriptor.IsTui
                ? $"Press Enter to launch the '{descriptor.Path}' TUI view."
                : "No live preview available for this command.\nPress Enter to execute.";
            return;
        }

        _preview.Title = $"Output Preview — cli {descriptor.Path}";
        _preview.Content = "Loading preview...";

        var cts = new CancellationTokenSource();
        _previewCts = cts;
        var width = _preview.ContentWidth;
        var previewAction = descriptor.Preview;

        _ = Task.Run(() =>
        {
            try
            {
                using var writer = new StringWriter();
                var previewConsole = AnsiConsole.Create(new AnsiConsoleSettings
                {
                    Ansi = AnsiSupport.No,
                    ColorSystem = ColorSystemSupport.NoColors,
                    Interactive = InteractionSupport.No,
                    Out = new AnsiConsoleOutput(writer),
                });
                previewConsole.Profile.Width = width;

                previewAction(previewConsole);

                if (cts.IsCancellationRequested)
                {
                    return;
                }

                var rendered = writer.ToString().TrimEnd();
                App?.Invoke(() =>
                {
                    if (!cts.IsCancellationRequested)
                    {
                        _preview.Content = rendered;
                    }
                });
            }
            catch (Exception ex)
            {
                if (!cts.IsCancellationRequested)
                {
                    App?.Invoke(() => _preview.Content = $"Preview error: {ex.Message}");
                }
            }
        }, cts.Token);
    }
}
