using System.Runtime.InteropServices;

namespace Cli;

internal static partial class TerminalCleanup
{
    private const int StdinFd = 0;
    private const int TcIFlush = 0;
    private const short PollIn = 0x0001;

    [StructLayout(LayoutKind.Sequential)]
    private struct PollFd
    {
        public int Fd;
        public short Events;
        public short Revents;
    }

    [LibraryImport("libc", SetLastError = true)]
    private static partial int tcflush(int fd, int queueSelector);

    [LibraryImport("libc", SetLastError = true)]
    private static partial int poll(ref PollFd fds, nuint nfds, int timeoutMs);

    /// <summary>
    /// Flushes any in-flight terminal query replies (e.g. CPR/OSC/DA1 responses
    /// triggered by Terminal.Gui's Init) so they do not leak into the parent shell.
    /// </summary>
    public static void DrainStdin(int settleMs = 50)
    {
        if (!OperatingSystem.IsLinux() || Console.IsInputRedirected)
        {
            return;
        }

        _ = tcflush(StdinFd, TcIFlush);

        var pfd = new PollFd { Fd = StdinFd, Events = PollIn };
        var deadline = Environment.TickCount64 + settleMs;
        while (true)
        {
            var remaining = (int)(deadline - Environment.TickCount64);
            if (remaining <= 0)
            {
                break;
            }

            if (poll(ref pfd, 1, remaining) > 0 && (pfd.Revents & PollIn) != 0)
            {
                _ = tcflush(StdinFd, TcIFlush);
                // Reset the short settle window in case another reply chunk follows.
                deadline = Environment.TickCount64 + 20;
            }
            else
            {
                break;
            }
        }
    }
}
