import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import fs from 'fs';
import path from 'path';
import { FOREGROUND_GUARD_CS, dirsCommand } from './auto-clicker';
import { keyFromScan, remapArgument, type KeyMapping } from '../shared/key-remap';

/**
 * Remappage clavier d'un jeu (Windows) : un worker PowerShell (Add-Type C#)
 * pose un hook clavier bas niveau qui avale la touche appuyée et envoie la
 * cible à sa place, seulement quand le jeu est au premier plan.
 *
 * - Les événements injectés passent tels quels (pas de boucle quand deux
 *   touches sont échangées ; macros et détecteur de rythme non remappés).
 * - Rien n'est remappé tant qu'Alt ou Windows est enfoncé.
 * - Le jeu perd le premier plan : les touches envoyées sont relâchées.
 * - Le worker n'existe que pendant une partie dont le jeu a un profil.
 */

/** Partie C# commune avec l'enregistreur de macros : lecture de `remapArgument`. */
export const REMAP_TABLE_CS = String.raw`
public static class DlsgmRemapTable {
  // Clé : code de balayage | étendu << 8 (Maj droite : étendu ou non selon Windows).
  public static int Key(int scan, int ext) { return scan == 54 ? scan : scan | (ext << 8); }

  public static System.Collections.Generic.Dictionary<int, int[]> Parse(string text) {
    var map = new System.Collections.Generic.Dictionary<int, int[]>();
    if (String.IsNullOrEmpty(text) || text == "-") return map;
    foreach (string entry in text.Split(',')) {
      string[] p = entry.Split(':');
      map[Key(int.Parse(p[0]), int.Parse(p[1]))] = new int[] { int.Parse(p[2]), int.Parse(p[3]), int.Parse(p[4]) };
    }
    return map;
  }
}
`;

export const REMAP_WORKER_SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
${FOREGROUND_GUARD_CS}
${REMAP_TABLE_CS}
public static class DlsgmRemap {
  delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr window, uint min, uint max);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr pid);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  [DllImport("user32.dll")] static extern uint MapVirtualKeyEx(uint code, uint type, IntPtr layout);

  [StructLayout(LayoutKind.Sequential)] public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [StructLayout(LayoutKind.Sequential)] struct KBD { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }

  static readonly HookProc keyProc = KeyHook;
  static volatile Dictionary<int, int[]> map = new Dictionary<int, int[]>();
  static volatile bool inGame;
  static bool acceptInjected;
  // Touches sources tenues → cible envoyée { scan, étendu, vk }.
  static readonly Dictionary<int, int[]> held = new Dictionary<int, int[]>();

  // Choix d'une touche depuis l'overlay : la prochaine touche appuyée dans le jeu est avalée et signalée.
  static volatile int captureRun;
  static int swallowed = -1;

  public static void Capture(int run, bool injected) {
    acceptInjected = injected;
    captureRun = run;
  }

  public static void SetMap(string text, bool injected) {
    ReleaseAll();
    acceptInjected = injected;
    map = DlsgmRemapTable.Parse(text);
  }

  // Marque des touches envoyées par ce worker : jamais remappées une seconde fois.
  static readonly UIntPtr MARK = new UIntPtr(0x444C524D);

  static void Send(int[] target, bool up) {
    keybd_event((byte)target[2], (byte)target[0], (uint)(target[1] == 1 ? 1 : 0) | (uint)(up ? 2 : 0), MARK);
  }

  // Envoi hors du verrou : keybd_event repasse par le hook.
  public static void ReleaseAll() {
    List<int[]> targets;
    lock (held) { targets = new List<int[]>(held.Values); held.Clear(); }
    foreach (int[] target in targets) Send(target, true);
  }

  static IntPtr KeyHook(int code, IntPtr wParam, IntPtr lParam) {
    if (code >= 0) {
      KBD k = (KBD)Marshal.PtrToStructure(lParam, typeof(KBD));
      bool ours = k.extra == new IntPtr(0x444C524D);
      if (!ours && ((k.flags & 0x10) == 0 || acceptInjected)) {
        int msg = (int)wParam;
        bool down = msg == 0x100 || msg == 0x104;
        int source = DlsgmRemapTable.Key((int)k.scan, (int)(k.flags & 1));
        int[] target;
        bool system = (k.flags & 0x20) != 0 || GetAsyncKeyState(0x5B) < 0 || GetAsyncKeyState(0x5C) < 0;
        // Touche captée : ni elle, ni sa répétition, ni son relâchement n'arrivent au jeu.
        if (source == swallowed) {
          if (!down) swallowed = -1;
          return new IntPtr(1);
        }
        if (down && captureRun != 0 && inGame && !system) {
          Console.Out.WriteLine("key " + captureRun + " " + k.scan + " " + (k.flags & 1));
          Console.Out.Flush();
          captureRun = 0;
          swallowed = source;
          return new IntPtr(1);
        }
        if (down) {
          if (inGame &&!system && map.TryGetValue(source, out target)) {
            int[] sent = (int[])target.Clone();
            if (sent[2] == 0) {
              IntPtr layout = GetKeyboardLayout(GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero));
              sent[2] = (int)MapVirtualKeyEx((uint)sent[0], 1, layout);
            }
            lock (held) held[source] = sent;
            Send(sent, false);
            return new IntPtr(1);
          }
        } else {
          bool found, shared = false;
          lock (held) {
            found = held.TryGetValue(source, out target);
            if (found) {
              held.Remove(source);
              // Deux touches vers la même cible : relâchée avec la dernière.
              foreach (int[] other in held.Values) if (other[0] == target[0] && other[1] == target[1]) shared = true;
            }
          }
          if (found) {
            if (!shared) Send(target, true);
            return new IntPtr(1);
          }
        }
      }
    }
    return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
  }

  public static void Start() {
    Thread watch = new Thread(() => {
      while (true) {
        bool now = DlsgmForeground.IsGame();
        if (inGame && !now) { inGame = false; ReleaseAll(); }
        inGame = now;
        Thread.Sleep(30);
      }
    });
    watch.IsBackground = true;
    watch.Start();
    Thread hook = new Thread(() => {
      IntPtr handle = SetWindowsHookEx(13, keyProc, GetModuleHandle(null), 0);
      Console.Out.WriteLine(handle == IntPtr.Zero ? "hookfailed" : "ready");
      Console.Out.Flush();
      MSG msg;
      while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
    });
    hook.IsBackground = true;
    hook.Start();
  }
}
'@
[DlsgmRemap]::Start()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { [DlsgmRemap]::ReleaseAll(); break }
  $p = $line.Split(' ')
  if ($p[0] -eq 'map') {
    [DlsgmRemap]::SetMap($p[1], $p[2] -eq '1')
  } elseif ($p[0] -eq 'capture') {
    [DlsgmRemap]::Capture([int]$p[1], $p[2] -eq '1')
  } elseif ($p[0] -eq 'dirs') {
    $text = ''
    if ($p.Length -gt 1) { $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1])) }
    [DlsgmForeground]::SetDirs([string[]]@($text.Split([char]10) | Where-Object { $_ -ne '' }))
  }
}
`;

/** `map <remappage> <injectés acceptés 0|1>` (1 : tests réels seulement). */
export function mapCommand(mappings: KeyMapping[], acceptInjected = false): string {
  return `map ${remapArgument(mappings)} ${acceptInjected ? 1 : 0}`;
}

/** Code de la touche captée ; null : touche non remappable ; undefined : choix abandonné. */
export type CapturedKey = string | null | undefined;

export class KeyRemapper {
  private worker: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> = Promise.resolve();
  private sent = '';
  private profile: { dir: string; mappings: KeyMapping[] } | null = null;
  // Choix d'une touche depuis l'overlay : jeu visé, et réponse attendue.
  private captureDir: string | null = null;
  private pending: ((key: CapturedKey) => void) | null = null;
  private run = 0;

  constructor(private readonly scriptDir: string) {}

  /** Profil du jeu en cours (dossier `dir`) ; null ou vide : plus de remappage, worker arrêté. */
  apply(profile: { dir: string; mappings: KeyMapping[] } | null): void {
    this.profile = profile && profile.mappings.length > 0 ? profile : null;
    this.sync();
  }

  private sync(): void {
    if (this.captureDir !== null) return;
    if (process.platform !== 'win32' || !this.profile) {
      this.stopWorker();
      return;
    }
    const worker = this.worker ?? this.start();
    const commands = `${dirsCommand([this.profile.dir])}\n${mapCommand(this.profile.mappings)}\n`;
    // Rafraîchissements répétés : ne pas relâcher les touches tenues pour rien.
    if (commands === this.sent) return;
    this.sent = commands;
    worker.stdin.write(commands);
  }

  /** Worker prêt à capter dans le jeu du dossier `dir` (son démarrage prend un instant). */
  prepareCapture(dir: string): Promise<void> {
    this.finishCapture(undefined);
    this.captureDir = dir;
    this.sent = '';
    const worker = this.worker ?? this.start();
    worker.stdin.write(`${dirsCommand([dir])}\n`);
    return this.ready;
  }

  /** Prochaine touche appuyée dans le jeu préparé par `prepareCapture`. */
  capture(acceptInjected = false): Promise<CapturedKey> {
    const worker = this.worker;
    if (!worker || this.captureDir === null) return Promise.resolve(undefined);
    this.pending?.(undefined);
    return new Promise(resolve => {
      this.pending = resolve;
      worker.stdin.write(`capture ${++this.run} ${acceptInjected ? 1 : 0}\n`);
    });
  }

  /** Abandon, ou fin du choix : retour au profil du jeu. */
  cancelCapture(): void {
    if (this.captureDir === null) return;
    this.worker?.stdin.write('capture 0 0\n');
    this.finishCapture(undefined);
  }

  private finishCapture(key: CapturedKey): void {
    const resolve = this.pending;
    this.pending = null;
    this.captureDir = null;
    resolve?.(key);
    this.sync();
  }

  private onLine(line: string): void {
    const [word, run, scan, ext] = line.split(' ');
    if (word === 'hookfailed') console.error('Remappage clavier : hook refusé par Windows.');
    if (word !== 'key' || Number(run) !== this.run || !this.pending) return;
    // La touche suivante (cible) se capte sans relancer la préparation.
    const resolve = this.pending;
    this.pending = null;
    resolve(keyFromScan(Number(scan), Number(ext)));
  }

  private start(): ChildProcessWithoutNullStreams {
    const scriptPath = path.join(this.scriptDir, 'key-remap.ps1');
    fs.writeFileSync(scriptPath, REMAP_WORKER_SCRIPT, 'utf8');
    const worker = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { windowsHide: true });
    this.worker = worker;
    let started: () => void = () => undefined;
    this.ready = new Promise<void>(resolve => (started = resolve));
    const lost = (reason: string) => {
      started();
      if (this.worker !== worker) return;
      console.error('Remappage clavier arrêté :', reason);
      this.worker = null;
      this.sent = '';
      const resolve = this.pending;
      this.pending = null;
      this.captureDir = null;
      resolve?.(undefined);
    };
    let buffer = '';
    worker.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines.map(l => l.trim())) {
        if (line === 'ready') started();
        else this.onLine(line);
      }
    });
    let stderr = '';
    worker.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    worker.on('error', error => lost(error.message));
    worker.on('exit', code => lost(stderr.trim() || `code ${code}`));
    return worker;
  }

  dispose(): void {
    this.profile = null;
    this.cancelCapture();
    this.stopWorker();
  }

  private stopWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.sent = '';
    if (!worker) return;
    // La fin de stdin relâche les touches tenues puis termine le script.
    worker.stdin.end();
    setTimeout(() => worker.kill(), 2000).unref();
  }
}
