using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace PxMacroMouseEngine
{
    public class ConfigRoot
    {
        public bool enabled { get; set; }
        public bool autoSwitch { get; set; }
        public string activeProfileId { get; set; }
        public string defaultProfileId { get; set; }
        public List<ProfileConfig> profiles { get; set; }
        public List<MacroConfig> macros { get; set; }
    }

    public class ProfileConfig
    {
        public string id { get; set; }
        public string name { get; set; }
        public string appExe { get; set; }
        public Dictionary<string, ButtonBinding> bindings { get; set; }
    }

    public class ButtonBinding
    {
        public string mode { get; set; } // "default", "remap", "macro", "rapid_fire"
        public List<int> keys { get; set; } // VK codes for remap
        public string mouseTarget { get; set; } // optional mouse target for remap or rapid_fire: "left", "right", "middle", "x1", "x2"
        public string macroId { get; set; }
        public string repeatMode { get; set; } // "once", "while_held", "toggle"
        public int intervalMs { get; set; } // for rapid_fire
        public string rapidMode { get; set; } // "while_held", "toggle"
    }

    public class MacroConfig
    {
        public string id { get; set; }
        public string name { get; set; }
        public List<MacroStep> steps { get; set; }
    }

    public class MacroStep
    {
        public string type { get; set; } // "key_down", "key_up", "key_tap", "mouse_down", "mouse_up", "mouse_click", "delay", "text"
        public int vk { get; set; }
        public string button { get; set; }
        public int ms { get; set; }
        public string text { get; set; }
    }

    public class IncomingCommand
    {
        public string cmd { get; set; }
        public ConfigRoot config { get; set; }
        public string profileId { get; set; }
        public bool enabled { get; set; }
    }

    class Program
    {
        // Hook constants
        private const int WH_MOUSE_LL = 14;
        private const int WH_KEYBOARD_LL = 13;

        private const int WM_LBUTTONDOWN = 0x0201;
        private const int WM_LBUTTONUP = 0x0202;
        private const int WM_RBUTTONDOWN = 0x0204;
        private const int WM_RBUTTONUP = 0x0205;
        private const int WM_MBUTTONDOWN = 0x0207;
        private const int WM_MBUTTONUP = 0x0208;
        private const int WM_MOUSEWHEEL = 0x020A;
        private const int WM_XBUTTONDOWN = 0x020B;
        private const int WM_XBUTTONUP = 0x020C;

        private const int WM_KEYDOWN = 0x0100;
        private const int WM_KEYUP = 0x0101;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_SYSKEYUP = 0x0105;

        private const uint LLMHF_INJECTED = 0x00000001;
        private const uint LLKHF_INJECTED = 0x00000010;
        private static readonly IntPtr SYNTHETIC_TAG = new IntPtr(0x4D4F4649); // "MOFI"

        // SendInput constants
        private const uint INPUT_MOUSE = 0;
        private const uint INPUT_KEYBOARD = 1;

        private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
        private const uint MOUSEEVENTF_LEFTUP = 0x0004;
        private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
        private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
        private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
        private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
        private const uint MOUSEEVENTF_XDOWN = 0x0080;
        private const uint MOUSEEVENTF_XUP = 0x0100;

        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;

        private const int VK_CONTROL = 0x11;
        private const int VK_MENU = 0x12; // Alt
        private const int VK_P = 0x50;

        private delegate IntPtr LowLevelHookProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int x; public int y; }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSLLHOOKSTRUCT
        {
            public POINT pt;
            public uint mouseData;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct INPUT
        {
            public uint type;
            public InputUnion U;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputUnion
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
            [FieldOffset(0)] public HARDWAREINPUT hi;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct HARDWAREINPUT
        {
            public uint uMsg;
            public ushort wParamL;
            public ushort wParamH;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public IntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public POINT pt;
        }

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelHookProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        private static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern IntPtr DispatchMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern bool PostThreadMessage(uint threadId, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        private const uint WM_QUIT = 0x0012;

        // Shared state
        private static readonly object StateLock = new object();
        private static readonly object StdoutLock = new object();
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };

        private static ConfigRoot _config = new ConfigRoot
        {
            enabled = true,
            autoSwitch = true,
            activeProfileId = "default",
            defaultProfileId = "default",
            profiles = new List<ProfileConfig>(),
            macros = new List<MacroConfig>()
        };

        private static IntPtr _mouseHook = IntPtr.Zero;
        private static IntPtr _kbdHook = IntPtr.Zero;
        private static LowLevelHookProc _mouseProcDelegate;
        private static LowLevelHookProc _kbdProcDelegate;
        private static uint _mainThreadId;

        // Active held/toggled tasks per button
        private static readonly Dictionary<string, CancellationTokenSource> _activeLoops = new Dictionary<string, CancellationTokenSource>();
        private static readonly HashSet<string> _heldRemaps = new HashSet<string>();

        // Recording state
        private static volatile bool _isRecording = false;
        private static Stopwatch _recordWatch = new Stopwatch();

        // Foreground app watcher
        private static string _lastForegroundExe = "";

        static void Main(string[] args)
        {
            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;
            _mainThreadId = GetCurrentThreadId();

            _mouseProcDelegate = MouseHookCallback;
            _kbdProcDelegate = KeyboardHookCallback;

            using (Process curProcess = Process.GetCurrentProcess())
            using (ProcessModule curModule = curProcess.MainModule)
            {
                IntPtr hMod = GetModuleHandle(curModule.ModuleName);
                _mouseHook = SetWindowsHookEx(WH_MOUSE_LL, _mouseProcDelegate, hMod, 0);
                _kbdHook = SetWindowsHookEx(WH_KEYBOARD_LL, _kbdProcDelegate, hMod, 0);
            }

            if (_mouseHook == IntPtr.Zero || _kbdHook == IntPtr.Zero)
            {
                Emit(new { @event = "error", message = "Failed to install Windows input hooks. Try running as administrator." });
            }
            else
            {
                Emit(new { @event = "ready", pid = Process.GetCurrentProcess().Id });
            }

            // Start stdin reader thread
            Thread stdinThread = new Thread(StdinLoop) { IsBackground = true };
            stdinThread.Start();

            // Start foreground window watcher thread
            Thread appWatchThread = new Thread(ForegroundWatchLoop) { IsBackground = true };
            appWatchThread.Start();

            // Initial device scan on background thread
            ThreadPool.QueueUserWorkItem(_ => ScanDevice());

            // Windows message pump (required for WH_MOUSE_LL / WH_KEYBOARD_LL)
            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }

            StopAllLoops();
            if (_mouseHook != IntPtr.Zero) UnhookWindowsHookEx(_mouseHook);
            if (_kbdHook != IntPtr.Zero) UnhookWindowsHookEx(_kbdHook);
        }

        private static void Emit(object payload)
        {
            try
            {
                string line = Json.Serialize(payload);
                lock (StdoutLock)
                {
                    Console.WriteLine(line);
                    Console.Out.Flush();
                }
            }
            catch { }
        }

        private static void StdinLoop()
        {
            try
            {
                string line;
                while ((line = Console.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (string.IsNullOrEmpty(line)) continue;
                    try
                    {
                        var cmd = Json.Deserialize<IncomingCommand>(line);
                        if (cmd == null) continue;
                        HandleCommand(cmd);
                    }
                    catch (Exception ex)
                    {
                        Emit(new { @event = "error", message = "JSON parse error: " + ex.Message });
                    }
                }
            }
            catch { }
            finally
            {
                PostThreadMessage(_mainThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
            }
        }

        private static void HandleCommand(IncomingCommand cmd)
        {
            switch (cmd.cmd)
            {
                case "set_config":
                    lock (StateLock)
                    {
                        if (cmd.config != null)
                        {
                            _config = cmd.config;
                            if (_config.profiles == null) _config.profiles = new List<ProfileConfig>();
                            if (_config.macros == null) _config.macros = new List<MacroConfig>();
                        }
                    }
                    StopAllLoops();
                    Emit(new { @event = "config_applied", enabled = _config.enabled, activeProfileId = _config.activeProfileId });
                    break;

                case "set_enabled":
                    lock (StateLock)
                    {
                        _config.enabled = cmd.enabled;
                    }
                    if (!cmd.enabled) StopAllLoops();
                    Emit(new { @event = "enabled_changed", enabled = cmd.enabled });
                    break;

                case "set_profile":
                    lock (StateLock)
                    {
                        _config.activeProfileId = cmd.profileId;
                    }
                    StopAllLoops();
                    Emit(new { @event = "profile_switched", profileId = cmd.profileId, reason = "manual" });
                    break;

                case "start_record":
                    StopAllLoops();
                    _recordWatch.Restart();
                    _isRecording = true;
                    Emit(new { @event = "record_state", recording = true });
                    break;

                case "stop_record":
                    _isRecording = false;
                    _recordWatch.Stop();
                    Emit(new { @event = "record_state", recording = false });
                    break;

                case "scan_device":
                    ThreadPool.QueueUserWorkItem(_ => ScanDevice());
                    break;

                case "list_processes":
                    ThreadPool.QueueUserWorkItem(_ => ListGuiProcesses());
                    break;

                case "quit":
                    PostThreadMessage(_mainThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
                    break;
            }
        }

        private static void ScanDevice()
        {
            bool mofiiDetected = false;
            var detectedDevices = new List<object>();
            try
            {
                using (var searcher = new ManagementObjectSearcher("SELECT Name, DeviceID, Status FROM Win32_PointingDevice"))
                {
                    foreach (ManagementObject obj in searcher.Get())
                    {
                        string name = Convert.ToString(obj["Name"] ?? "");
                        string deviceId = Convert.ToString(obj["DeviceID"] ?? "");
                        string status = Convert.ToString(obj["Status"] ?? "");
                        bool isMofii = deviceId.IndexOf("VID_3151&PID_3020", StringComparison.OrdinalIgnoreCase) >= 0;
                        if (isMofii) mofiiDetected = true;
                        detectedDevices.Add(new { name, deviceId, status, isMofii });
                    }
                }
            }
            catch (Exception ex)
            {
                Emit(new { @event = "device_status", connected = false, error = ex.Message, devices = detectedDevices });
                return;
            }

            Emit(new
            {
                @event = "device_status",
                connected = mofiiDetected,
                vidPid = "VID_3151&PID_3020",
                model = "MOFii M109 Wireless",
                devices = detectedDevices
            });
        }

        private static void ListGuiProcesses()
        {
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                foreach (var p in Process.GetProcesses())
                {
                    try
                    {
                        if (p.MainWindowHandle != IntPtr.Zero && !string.IsNullOrWhiteSpace(p.MainWindowTitle))
                        {
                            names.Add(p.ProcessName + ".exe");
                        }
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            }
            catch { }

            var sorted = names.OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList();
            Emit(new { @event = "process_list", processes = sorted });
        }

        private static void ForegroundWatchLoop()
        {
            while (true)
            {
                Thread.Sleep(400);
                try
                {
                    bool autoSwitch;
                    string defaultProfileId;
                    string currentProfileId;
                    List<ProfileConfig> profiles;

                    lock (StateLock)
                    {
                        autoSwitch = _config.autoSwitch;
                        defaultProfileId = _config.defaultProfileId ?? "default";
                        currentProfileId = _config.activeProfileId ?? defaultProfileId;
                        profiles = _config.profiles != null ? _config.profiles.ToList() : new List<ProfileConfig>();
                    }

                    if (!autoSwitch || profiles.Count == 0) continue;

                    IntPtr hwnd = GetForegroundWindow();
                    if (hwnd == IntPtr.Zero) continue;

                    uint pid;
                    GetWindowThreadProcessId(hwnd, out pid);
                    if (pid == 0) continue;

                    string exeName = "";
                    try
                    {
                        using (var proc = Process.GetProcessById((int)pid))
                        {
                            exeName = proc.ProcessName + ".exe";
                        }
                    }
                    catch { continue; }

                    if (string.Equals(exeName, _lastForegroundExe, StringComparison.OrdinalIgnoreCase))
                        continue;

                    _lastForegroundExe = exeName;

                    // Ignore our own Electron UI so user can configure profiles without immediately switching away
                    if (exeName.Equals("PX MacroMouse.exe", StringComparison.OrdinalIgnoreCase) ||
                        exeName.Equals("electron.exe", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    string matchedProfileId = defaultProfileId;
                    foreach (var prof in profiles)
                    {
                        if (string.IsNullOrWhiteSpace(prof.appExe)) continue;
                        var targets = prof.appExe.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries);
                        foreach (var t in targets)
                        {
                            string clean = t.Trim();
                            if (clean.Length == 0) continue;
                            if (!clean.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                                clean += ".exe";

                            if (exeName.Equals(clean, StringComparison.OrdinalIgnoreCase))
                            {
                                matchedProfileId = prof.id;
                                break;
                            }
                        }
                        if (matchedProfileId != defaultProfileId) break;
                    }

                    if (matchedProfileId != currentProfileId)
                    {
                        lock (StateLock)
                        {
                            _config.activeProfileId = matchedProfileId;
                        }
                        StopAllLoops();
                        Emit(new { @event = "profile_switched", profileId = matchedProfileId, processName = exeName, reason = "auto" });
                    }
                }
                catch { }
            }
        }

        private static ProfileConfig GetActiveProfile()
        {
            if (_config == null || _config.profiles == null || _config.profiles.Count == 0)
                return null;
            var p = _config.profiles.FirstOrDefault(x => x.id == _config.activeProfileId);
            if (p == null)
                p = _config.profiles.FirstOrDefault(x => x.id == _config.defaultProfileId) ?? _config.profiles[0];
            return p;
        }

        private static IntPtr KeyboardHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                var info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                bool isSynthetic = (info.flags & LLKHF_INJECTED) != 0 || info.dwExtraInfo == SYNTHETIC_TAG;

                int msg = wParam.ToInt32();
                bool isDown = (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN);
                bool isUp = (msg == WM_KEYUP || msg == WM_SYSKEYUP);

                if (!isSynthetic)
                {
                    // Global Panic Hotkey: Ctrl + Alt + P toggles engine pause/resume
                    if (isDown && info.vkCode == VK_P)
                    {
                        bool ctrl = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
                        bool alt = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0;
                        if (ctrl && alt)
                        {
                            bool nextState;
                            lock (StateLock)
                            {
                                _config.enabled = !_config.enabled;
                                nextState = _config.enabled;
                            }
                            if (!nextState) StopAllLoops();
                            Emit(new { @event = "enabled_changed", enabled = nextState, reason = "hotkey" });
                            return (IntPtr)1;
                        }
                    }

                    if (_isRecording && (isDown || isUp))
                    {
                        int elapsed = (int)_recordWatch.ElapsedMilliseconds;
                        _recordWatch.Restart();
                        int vk = (int)info.vkCode;
                        ThreadPool.QueueUserWorkItem(_ =>
                        {
                            Emit(new
                            {
                                @event = "recorded_input",
                                stepType = isDown ? "key_down" : "key_up",
                                vk = vk,
                                delayMs = elapsed
                            });
                        });
                    }
                }
            }
            return CallNextHookEx(_kbdHook, nCode, wParam, lParam);
        }

        private static IntPtr MouseHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                var info = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                bool isSynthetic = (info.flags & LLMHF_INJECTED) != 0 || info.dwExtraInfo == SYNTHETIC_TAG;

                if (!isSynthetic)
                {
                    int msg = wParam.ToInt32();
                    string button = null;
                    bool isDown = false;
                    bool isUp = false;
                    bool isWheel = false;

                    switch (msg)
                    {
                        case WM_LBUTTONDOWN: button = "left"; isDown = true; break;
                        case WM_LBUTTONUP: button = "left"; isUp = true; break;
                        case WM_RBUTTONDOWN: button = "right"; isDown = true; break;
                        case WM_RBUTTONUP: button = "right"; isUp = true; break;
                        case WM_MBUTTONDOWN: button = "middle"; isDown = true; break;
                        case WM_MBUTTONUP: button = "middle"; isUp = true; break;
                        case WM_XBUTTONDOWN:
                            button = ((info.mouseData >> 16) == 1) ? "x1" : "x2";
                            isDown = true;
                            break;
                        case WM_XBUTTONUP:
                            button = ((info.mouseData >> 16) == 1) ? "x1" : "x2";
                            isUp = true;
                            break;
                        case WM_MOUSEWHEEL:
                            short delta = (short)((info.mouseData >> 16) & 0xFFFF);
                            button = delta > 0 ? "scroll_up" : "scroll_down";
                            isWheel = true;
                            break;
                    }

                    if (button != null)
                    {
                        if (_isRecording)
                        {
                            if (isDown || isUp)
                            {
                                int elapsed = (int)_recordWatch.ElapsedMilliseconds;
                                _recordWatch.Restart();
                                string recBtn = button;
                                bool recDown = isDown;
                                ThreadPool.QueueUserWorkItem(_ =>
                                {
                                    Emit(new
                                    {
                                        @event = "recorded_input",
                                        stepType = recDown ? "mouse_down" : "mouse_up",
                                        button = recBtn,
                                        delayMs = elapsed
                                    });
                                });
                            }
                            return CallNextHookEx(_mouseHook, nCode, wParam, lParam);
                        }

                        ButtonBinding binding = null;
                        bool engineEnabled = false;
                        lock (StateLock)
                        {
                            engineEnabled = _config != null && _config.enabled;
                            if (engineEnabled)
                            {
                                var prof = GetActiveProfile();
                                if (prof != null && prof.bindings != null && prof.bindings.ContainsKey(button))
                                {
                                    binding = prof.bindings[button];
                                }
                            }
                        }

                        if (engineEnabled && binding != null && !string.IsNullOrEmpty(binding.mode) && binding.mode != "default")
                        {
                            bool swallow = HandleBinding(button, binding, isDown, isUp, isWheel);
                            if (swallow) return (IntPtr)1;
                        }
                    }
                }
            }
            return CallNextHookEx(_mouseHook, nCode, wParam, lParam);
        }

        private static bool HandleBinding(string button, ButtonBinding binding, bool isDown, bool isUp, bool isWheel)
        {
            switch (binding.mode)
            {
                case "remap":
                    if (isWheel)
                    {
                        ThreadPool.QueueUserWorkItem(_ =>
                        {
                            if (!string.IsNullOrEmpty(binding.mouseTarget))
                            {
                                SendMouseButton(binding.mouseTarget, true);
                                Thread.Sleep(15);
                                SendMouseButton(binding.mouseTarget, false);
                            }
                            else if (binding.keys != null && binding.keys.Count > 0)
                            {
                                SendKeyCombo(binding.keys, true);
                                Thread.Sleep(15);
                                SendKeyCombo(binding.keys, false);
                            }
                        });
                        return true;
                    }

                    if (isDown)
                    {
                        lock (_heldRemaps) { _heldRemaps.Add(button); }
                        ThreadPool.QueueUserWorkItem(_ =>
                        {
                            if (!string.IsNullOrEmpty(binding.mouseTarget))
                                SendMouseButton(binding.mouseTarget, true);
                            else if (binding.keys != null && binding.keys.Count > 0)
                                SendKeyCombo(binding.keys, true);
                        });
                        return true;
                    }
                    if (isUp)
                    {
                        bool wasHeld;
                        lock (_heldRemaps) { wasHeld = _heldRemaps.Remove(button); }
                        if (wasHeld)
                        {
                            ThreadPool.QueueUserWorkItem(_ =>
                            {
                                if (!string.IsNullOrEmpty(binding.mouseTarget))
                                    SendMouseButton(binding.mouseTarget, false);
                                else if (binding.keys != null && binding.keys.Count > 0)
                                    SendKeyCombo(binding.keys, false);
                            });
                            return true;
                        }
                    }
                    return false;

                case "macro":
                    MacroConfig macro = null;
                    lock (StateLock)
                    {
                        if (_config.macros != null)
                            macro = _config.macros.FirstOrDefault(m => m.id == binding.macroId);
                    }
                    if (macro == null || macro.steps == null || macro.steps.Count == 0)
                        return false;

                    string repMode = string.IsNullOrEmpty(binding.repeatMode) ? "once" : binding.repeatMode;

                    if (isWheel)
                    {
                        ThreadPool.QueueUserWorkItem(_ => ExecuteMacroOnce(macro, CancellationToken.None));
                        return true;
                    }

                    if (repMode == "once")
                    {
                        if (isDown)
                        {
                            ThreadPool.QueueUserWorkItem(_ => ExecuteMacroOnce(macro, CancellationToken.None));
                            return true;
                        }
                        if (isUp) return true;
                    }
                    else if (repMode == "while_held")
                    {
                        if (isDown)
                        {
                            StartLoop(button, ct =>
                            {
                                while (!ct.IsCancellationRequested)
                                {
                                    ExecuteMacroOnce(macro, ct);
                                    if (!WaitCancellable(10, ct)) break;
                                }
                            });
                            return true;
                        }
                        if (isUp)
                        {
                            StopLoop(button);
                            return true;
                        }
                    }
                    else if (repMode == "toggle")
                    {
                        if (isDown)
                        {
                            if (IsLoopRunning(button))
                            {
                                StopLoop(button);
                            }
                            else
                            {
                                StartLoop(button, ct =>
                                {
                                    while (!ct.IsCancellationRequested)
                                    {
                                        ExecuteMacroOnce(macro, ct);
                                        if (!WaitCancellable(10, ct)) break;
                                    }
                                });
                            }
                            return true;
                        }
                        if (isUp) return true;
                    }
                    return false;

                case "rapid_fire":
                    int interval = binding.intervalMs < 10 ? 10 : binding.intervalMs;
                    string target = string.IsNullOrEmpty(binding.mouseTarget) ? "left" : binding.mouseTarget;
                    string rMode = string.IsNullOrEmpty(binding.rapidMode) ? "while_held" : binding.rapidMode;

                    if (isWheel) return false;

                    if (rMode == "while_held")
                    {
                        if (isDown)
                        {
                            StartLoop(button, ct => RapidFireLoop(target, interval, ct));
                            return true;
                        }
                        if (isUp)
                        {
                            StopLoop(button);
                            return true;
                        }
                    }
                    else if (rMode == "toggle")
                    {
                        if (isDown)
                        {
                            if (IsLoopRunning(button)) StopLoop(button);
                            else StartLoop(button, ct => RapidFireLoop(target, interval, ct));
                            return true;
                        }
                        if (isUp) return true;
                    }
                    return false;
            }
            return false;
        }

        private static void RapidFireLoop(string targetButton, int intervalMs, CancellationToken ct)
        {
            int holdMs = Math.Min(12, Math.Max(4, intervalMs / 3));
            int restMs = Math.Max(4, intervalMs - holdMs);

            while (!ct.IsCancellationRequested)
            {
                SendMouseButton(targetButton, true);
                if (!WaitCancellable(holdMs, ct))
                {
                    SendMouseButton(targetButton, false);
                    break;
                }
                SendMouseButton(targetButton, false);
                if (!WaitCancellable(restMs, ct)) break;
            }
        }

        private static void ExecuteMacroOnce(MacroConfig macro, CancellationToken ct)
        {
            foreach (var step in macro.steps)
            {
                if (ct.IsCancellationRequested) break;
                switch (step.type)
                {
                    case "key_down":
                        SendKey(step.vk, true);
                        break;
                    case "key_up":
                        SendKey(step.vk, false);
                        break;
                    case "key_tap":
                        SendKey(step.vk, true);
                        WaitCancellable(15, ct);
                        SendKey(step.vk, false);
                        break;
                    case "mouse_down":
                        SendMouseButton(step.button ?? "left", true);
                        break;
                    case "mouse_up":
                        SendMouseButton(step.button ?? "left", false);
                        break;
                    case "mouse_click":
                        SendMouseButton(step.button ?? "left", true);
                        WaitCancellable(15, ct);
                        SendMouseButton(step.button ?? "left", false);
                        break;
                    case "delay":
                        WaitCancellable(Math.Max(1, step.ms), ct);
                        break;
                    case "text":
                        if (!string.IsNullOrEmpty(step.text))
                            SendUnicodeText(step.text, ct);
                        break;
                }
            }
        }

        private static bool WaitCancellable(int ms, CancellationToken ct)
        {
            if (ms <= 0) return !ct.IsCancellationRequested;
            return !ct.WaitHandle.WaitOne(ms);
        }

        private static void StartLoop(string button, Action<CancellationToken> work)
        {
            StopLoop(button);
            var cts = new CancellationTokenSource();
            lock (_activeLoops)
            {
                _activeLoops[button] = cts;
            }
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try { work(cts.Token); }
                catch { }
            });
        }

        private static void StopLoop(string button)
        {
            CancellationTokenSource cts = null;
            lock (_activeLoops)
            {
                if (_activeLoops.TryGetValue(button, out cts))
                    _activeLoops.Remove(button);
            }
            if (cts != null)
            {
                try { cts.Cancel(); cts.Dispose(); } catch { }
            }
        }

        private static bool IsLoopRunning(string button)
        {
            lock (_activeLoops)
            {
                return _activeLoops.ContainsKey(button);
            }
        }

        private static void StopAllLoops()
        {
            List<CancellationTokenSource> list;
            lock (_activeLoops)
            {
                list = _activeLoops.Values.ToList();
                _activeLoops.Clear();
            }
            foreach (var cts in list)
            {
                try { cts.Cancel(); cts.Dispose(); } catch { }
            }
            lock (_heldRemaps) { _heldRemaps.Clear(); }
        }

        private static bool IsExtendedKey(int vk)
        {
            switch (vk)
            {
                case 0x21: // PageUp
                case 0x22: // PageDown
                case 0x23: // End
                case 0x24: // Home
                case 0x25: // Left
                case 0x26: // Up
                case 0x27: // Right
                case 0x28: // Down
                case 0x2D: // Insert
                case 0x2E: // Delete
                case 0x5B: // LWin
                case 0x5C: // RWin
                case 0xA3: // RCtrl
                case 0xA5: // RAlt
                    return true;
                default:
                    return false;
            }
        }

        private static void SendKey(int vk, bool down)
        {
            uint flags = down ? 0 : KEYEVENTF_KEYUP;
            if (IsExtendedKey(vk)) flags |= KEYEVENTF_EXTENDEDKEY;

            var input = new INPUT
            {
                type = INPUT_KEYBOARD,
                U = new InputUnion
                {
                    ki = new KEYBDINPUT
                    {
                        wVk = (ushort)vk,
                        wScan = 0,
                        dwFlags = flags,
                        time = 0,
                        dwExtraInfo = SYNTHETIC_TAG
                    }
                }
            };
            SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT)));
        }

        private static void SendKeyCombo(List<int> vks, bool down)
        {
            if (vks == null || vks.Count == 0) return;
            var order = down ? vks : Enumerable.Reverse(vks).ToList();
            foreach (int vk in order)
            {
                SendKey(vk, down);
            }
        }

        private static void SendUnicodeText(string text, CancellationToken ct)
        {
            foreach (char ch in text)
            {
                if (ct.IsCancellationRequested) break;
                var inputs = new[]
                {
                    new INPUT
                    {
                        type = INPUT_KEYBOARD,
                        U = new InputUnion
                        {
                            ki = new KEYBDINPUT
                            {
                                wVk = 0,
                                wScan = ch,
                                dwFlags = KEYEVENTF_UNICODE,
                                time = 0,
                                dwExtraInfo = SYNTHETIC_TAG
                            }
                        }
                    },
                    new INPUT
                    {
                        type = INPUT_KEYBOARD,
                        U = new InputUnion
                        {
                            ki = new KEYBDINPUT
                            {
                                wVk = 0,
                                wScan = ch,
                                dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                                time = 0,
                                dwExtraInfo = SYNTHETIC_TAG
                            }
                        }
                    }
                };
                SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
                Thread.Sleep(5);
            }
        }

        private static void SendMouseButton(string button, bool down)
        {
            uint flags = 0;
            uint data = 0;
            switch (button)
            {
                case "left": flags = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP; break;
                case "right": flags = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP; break;
                case "middle": flags = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP; break;
                case "x1": flags = down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 1; break;
                case "x2": flags = down ? MOUSEEVENTF_XDOWN : MOUSEEVENTF_XUP; data = 2; break;
                default: return;
            }

            var input = new INPUT
            {
                type = INPUT_MOUSE,
                U = new InputUnion
                {
                    mi = new MOUSEINPUT
                    {
                        dx = 0,
                        dy = 0,
                        mouseData = data,
                        dwFlags = flags,
                        time = 0,
                        dwExtraInfo = SYNTHETIC_TAG
                    }
                }
            };
            SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT)));
        }
    }
}
