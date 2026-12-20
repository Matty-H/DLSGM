import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Camera, Clapperboard, Cpu, Keyboard, Languages, MousePointerClick, ScanEye, TextCursorInput, X, type LucideIcon } from 'lucide-react';
import { formatClock } from '../../lib/autoClicker.js';
import { formatLastPlayed, formatPlayTime } from '../../lib/timeFormatter.js';
import { ipcErrorMessage } from '../../lib/gameTools.js';
import OverlayPixelTriggers from './OverlayPixelTriggers';
import OverlayMacros from './OverlayMacros';
import OverlayTextractor from './OverlayTextractor';
import KeyRemapEditor from '../KeyRemapEditor/KeyRemapEditor';
import { gameKeySource } from '../../lib/keyCapture.js';
import CaptureGallery from '../CaptureGallery/CaptureGallery';
import type { OverlayGame, OverlayState } from '../../../../shared/ipc-types';
import { t, uiLocale } from '../../lib/i18n.js';
import Logo from '../Logo/Logo';
import Trans from '../Trans/Trans';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="section-title text-[11px]">{label}</span>
      <span className="text-[18px] font-bold tabular-nums">{value}</span>
    </div>
  );
}

/** Interrupteur à la souris (l'overlay ne reçoit jamais le clavier). */
function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={event => {
        event.stopPropagation();
        onChange(!checked);
      }}
      className={`relative h-5 w-[34px] flex-shrink-0 rounded-full transition-colors disabled:cursor-not-allowed ${checked ? 'bg-accent' : 'bg-white/20'}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-4' : 'left-0.5'}`} />
    </button>
  );
}

type ToolId = 'clicker' | 'trigger' | 'macro' | 'keys' | 'textractor' | 'captures';

interface Tool {
  id: ToolId;
  Icon: LucideIcon;
  name: string;
  /** Ligne d'état sous le nom (point de couleur + texte, raccourci). */
  status: ReactNode;
  tone: 'on' | 'off';
  /** Interrupteur « ajouter à ce jeu » ; absent pour les outils sans réglage par jeu. */
  toggle?: { checked: boolean; disabled: boolean; onChange: (next: boolean) => void };
}

function Status({ tone, children }: { tone: 'on' | 'off'; children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-text-muted">
      <span className={`h-2 w-2 flex-shrink-0 rounded-full ${tone === 'on' ? 'bg-play' : 'bg-white/25'}`} />
      {children}
    </span>
  );
}

function ToolTile({ tool, selected, onSelect }: { tool: Tool; selected: boolean; onSelect: () => void }) {
  const { Icon } = tool;
  const added = tool.toggle ? tool.toggle.checked && !tool.toggle.disabled : false;
  return (
    <div
      onClick={onSelect}
      className={`flex cursor-pointer flex-col gap-1.5 rounded-md border p-3 transition-colors ${
        selected ? 'border-accent bg-accent/15' : added ? 'border-accent/30 bg-accent/8 hover:border-accent/60' : 'border-transparent bg-white/5 hover:bg-white/10'
      }`}
    >
      <div className="flex items-center gap-2 text-[13px] font-bold">
        <Icon size={15} strokeWidth={2.25} className="flex-shrink-0" />
        <span className="min-w-0 flex-1 truncate">{tool.name}</span>
        {tool.toggle && <Switch checked={tool.toggle.checked} disabled={tool.toggle.disabled} label={tool.name} onChange={tool.toggle.onChange} />}
      </div>
      <Status tone={tool.tone}>{tool.status}</Status>
    </div>
  );
}

function DetailHeader({ Icon, name, children }: { Icon: LucideIcon; name: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-[13px] font-bold">
      <Icon size={15} strokeWidth={2.25} />
      <span className="flex-1">{name}</span>
      {children}
    </div>
  );
}

const Hint = ({ children }: { children: ReactNode }) => <p className="m-0 text-[12px] leading-relaxed text-text-muted">{children}</p>;

interface GameSectionProps {
  game: OverlayGame;
  state: OverlayState;
  now: number;
  refresh: () => void;
  setError: (message: string | null) => void;
}

function GameSection({ game, state, now, refresh, setError }: GameSectionProps) {
  const [selected, setSelected] = useState<ToolId | null>(null);
  const sessionSeconds = (now - new Date(game.startedAt).getTime()) / 1000;
  const { clickerSettings, triggerSettings, macroSettings } = state;

  const run = (action: Promise<unknown>) => {
    setError(null);
    action.then(refresh).catch(err => setError(ipcErrorMessage(err)));
  };
  const mapped = state.gameRemaps[game.id] ?? [];
  const zones = state.gameTriggers[game.id] ?? [];
  const macros = state.gameMacros[game.id]?.macros ?? [];
  const textractor = state.textractor[game.id];
  const offInSettings = t('Désactivé dans les Paramètres');
  const notAdded = t('Non ajouté à ce jeu');

  const tools: Tool[] = [];
  if (state.clicker.available) {
    const added = game.autoClickerEnabled && clickerSettings.enabled;
    tools.push({
      id: 'clicker',
      Icon: MousePointerClick,
      name: t('Auto-clicker'),
      tone: added ? 'on' : 'off',
      status: !clickerSettings.enabled ? offInSettings : !game.autoClickerEnabled ? notAdded : (
        <>
          {state.clicker.running ? (state.clicker.paused ? t('En pause') : t('En marche')) : t('Prêt')} <span className="kbd">{clickerSettings.hotkey}</span>
        </>
      ),
      toggle: { checked: game.autoClickerEnabled, disabled: !clickerSettings.enabled, onChange: next => run(window.electronAPI.setGameAutoClicker(game.id, next)) }
    });
  }
  if (state.trigger.available) {
    const added = game.pixelTriggerEnabled && triggerSettings.enabled;
    tools.push({
      id: 'trigger',
      Icon: ScanEye,
      name: t('Détecteur de rythme'),
      tone: added ? 'on' : 'off',
      status: !triggerSettings.enabled ? offInSettings : !game.pixelTriggerEnabled ? notAdded : (
        <>
          {state.trigger.running ? (state.trigger.paused ? t('En pause') : t('En marche')) : t('Zones : {n}', { n: zones.length })} <span className="kbd">{triggerSettings.hotkey}</span>
        </>
      ),
      toggle: { checked: game.pixelTriggerEnabled, disabled: !triggerSettings.enabled, onChange: next => run(window.electronAPI.setGamePixelTrigger(game.id, next)) }
    });
  }
  if (state.macro.available) {
    const added = game.macroEnabled && macroSettings.enabled;
    tools.push({
      id: 'macro',
      Icon: Clapperboard,
      name: t('Macros'),
      tone: added ? 'on' : 'off',
      status: !macroSettings.enabled ? offInSettings : !game.macroEnabled ? notAdded : (
        <>
          {state.macro.recording ? t('Enregistrement') : state.macro.playing ? t('Lecture') : t('Macros : {n}', { n: macros.length })}{' '}
          <span className="kbd">{macroSettings.recordHotkey}</span> <span className="kbd">{macroSettings.playHotkey}</span>
        </>
      ),
      toggle: { checked: game.macroEnabled, disabled: !macroSettings.enabled, onChange: next => run(window.electronAPI.setGameMacroEnabled(game.id, next)) }
    });
  }
  if (window.electronAPI.platform === 'win32') {
    tools.push({ id: 'keys', Icon: Keyboard, name: t('Touches'), tone: mapped.length > 0 ? 'on' : 'off', status: mapped.length > 0 ? t('Touches remappées : {n}', { n: mapped.length }) : t('Aucune touche remappée') });
  }
  if (textractor) {
    tools.push({ id: 'textractor', Icon: TextCursorInput, name: 'Textractor', tone: textractor.running ? 'on' : 'off', status: textractor.running ? t('En marche') : t('Arrêté') });
  }
  if (state.screenshot.enabled) {
    tools.push({ id: 'captures', Icon: Camera, name: t('Captures'), tone: 'on', status: <span className="kbd">{state.screenshot.hotkey}</span> });
  }

  // Détail ouvert par défaut : le premier outil déjà ajouté à ce jeu.
  const current = tools.find(tool => tool.id === selected) ?? tools.find(tool => tool.toggle?.checked && !tool.toggle.disabled) ?? tools[0];

  let detail: ReactNode = null;
  switch (current?.id) {
    case 'clicker':
      detail = (
        <>
          <DetailHeader Icon={MousePointerClick} name={t('Auto-clicker')} />
          <Hint>
            {clickerSettings.enabled ? (
              <Trans text={t("Un témoin s'affichera en bas à gauche de la fenêtre du jeu : {hotkey} démarre / arrête les clics, un clic sur le témoin (à l'arrêt) règle l'intervalle et le raccourci.")} values={{ hotkey: <span className="kbd">{clickerSettings.hotkey}</span> }} />
            ) : (
              t("Active d'abord l'auto-clicker dans Paramètres › Outils en jeu.")
            )}
          </Hint>
        </>
      );
      break;
    case 'trigger':
      detail = (
        <>
          <DetailHeader Icon={ScanEye} name={t('Détecteur de rythme')} />
          <Hint>
            {triggerSettings.enabled ? (
              <Trans text={t("Clique quand une note passe dans une zone. Un témoin s'affichera en bas à gauche et les zones seront encadrées sur le jeu (vert à chaque clic) : {hotkey} démarre / arrête.")} values={{ hotkey: <span className="kbd">{triggerSettings.hotkey}</span> }} />
            ) : (
              t("Active d'abord le détecteur de rythme dans Paramètres › Outils en jeu.")
            )}
          </Hint>
          {game.pixelTriggerEnabled && triggerSettings.enabled && (
            <OverlayPixelTriggers gameId={game.id} triggers={zones} status={state.trigger} settings={triggerSettings} onSaved={refresh} className="" />
          )}
        </>
      );
      break;
    case 'macro':
      detail = (
        <>
          <DetailHeader Icon={Clapperboard} name={t('Macros')} />
          <Hint>
            {macroSettings.enabled ? (
              <Trans text={t('Enregistre tes clics et touches dans le jeu puis les rejoue : {record} enregistre, {play} rejoue la macro choisie ci-dessous.')} values={{ record: <span className="kbd">{macroSettings.recordHotkey}</span>, play: <span className="kbd">{macroSettings.playHotkey}</span> }} />
            ) : (
              t("Active d'abord l'enregistreur de macros dans Paramètres › Outils en jeu.")
            )}
          </Hint>
          {game.macroEnabled && macroSettings.enabled && (
            <OverlayMacros gameId={game.id} data={state.gameMacros[game.id]} status={state.macro} settings={macroSettings} onChanged={refresh} />
          )}
        </>
      );
      break;
    case 'keys':
      detail = (
        <>
          <DetailHeader Icon={Keyboard} name={t('Touches')} />
          <KeyRemapEditor
            value={mapped}
            source={() => gameKeySource(game.id)}
            onChange={mappings => run(window.electronAPI.setGameKeyRemap(game.id, mappings))}
          />
        </>
      );
      break;
    case 'textractor':
      detail = textractor ? <OverlayTextractor gameId={game.id} view={textractor} /> : null;
      break;
    case 'captures':
      detail = (
        <>
          <DetailHeader Icon={Camera} name={t('Captures')} />
          <CaptureGallery gameId={game.id} limit={6} inOverlay />
        </>
      );
      break;
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="panel flex flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <img src={`atom://img/${game.id}/work_image.jpg`} alt="" className="h-12 w-[72px] flex-shrink-0 rounded-sm object-cover" />
          <div className="min-w-0">
            <div className="truncate text-[16px] font-bold">{game.name}</div>
            <div className="truncate text-[12px] text-text-muted">
              {game.id} · {t('lancé à {time}', { time: new Date(game.startedAt).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' }) })}
              {game.lastPlayed && ` · ${t('Session précédente : {when}', { when: formatLastPlayed(game.lastPlayed) })}`}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Stat label={t('Session')} value={formatClock(sessionSeconds)} />
          <Stat label={t('Temps total')} value={formatPlayTime(game.previousPlayTime + sessionSeconds) || t('< 1 min')} />
          <Stat label={t('Sessions')} value={String(game.sessionCount + 1)} />
        </div>
      </div>

      {tools.length > 0 && (
        <>
          <span className="section-title px-1 text-[11px]">{t('Outils pour ce jeu')}</span>
          <div className="grid grid-cols-2 gap-2">
            {tools.map(tool => (
              <ToolTile key={tool.id} tool={tool} selected={tool.id === current?.id} onSelect={() => setSelected(tool.id)} />
            ))}
          </div>
          {detail && <div className="panel flex flex-col gap-2.5 p-4">{detail}</div>}
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {state.screenshot.enabled && (
          <button type="button" className="btn flex-1 justify-center py-2.5" onClick={() => window.electronAPI.takeScreenshot().catch(err => setError(ipcErrorMessage(err)))}>
            <Camera size={15} strokeWidth={2.25} />
            {t('Capturer')} <span className="kbd">{state.screenshot.hotkey}</span>
          </button>
        )}
        {state.cheatEngine && (
          <button
            type="button"
            className="btn flex-1 justify-center py-2.5"
            title={t("S'attache à ce jeu et charge sa table. Ce que tu y ajoutes est enregistré tout seul dans la table du jeu, sans Ctrl+S. Si Cheat Engine demande d'exécuter le script Lua, réponds « Yes » (Paramètres › Lancement permet de supprimer la question).")}
            onClick={() => {
              setError(null);
              window.electronAPI.openGameCheatEngine(game.id).catch(err => setError(ipcErrorMessage(err)));
            }}
          >
            <Cpu size={15} strokeWidth={2.25} />
            {t('Cheat Engine')}
          </button>
        )}
        {state.ocr.enabled && (
          <button type="button" className="btn btn-primary flex-[1.3] justify-center py-2.5" onClick={() => window.electronAPI.ocrTranslateNow().catch(err => setError(ipcErrorMessage(err)))}>
            <Languages size={15} strokeWidth={2.25} />
            {t("Traduire l'écran du jeu")} <span className="kbd">{state.ocr.hotkey}</span>
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * Overlay en jeu (Maj+Tab), façon overlay Steam : fenêtre transparente
 * toujours au premier plan (src/main/overlay.ts) qui charge ce renderer à la
 * route #overlay. Par jeu : en-tête compact (session, temps de jeu), une tuile
 * par outil (interrupteur « ajouter à ce jeu », état, raccourci) dont le détail
 * (zones du détecteur, macros, touches, captures…) s'ouvre dessous, et les
 * actions rapides (capture, Cheat Engine, traduction). L'état et les réglages
 * rapides de l'auto-clicker sont dans le témoin en bas à gauche
 * (src/main/clicker-hud.ts). Elle ne prend pas le focus (le jeu reste au
 * premier plan) : seuls Maj+Tab et Échap (raccourci global le temps de
 * l'affichage) la ferment, pas un clic ailleurs.
 */
export default function OverlayApp() {
  const [state, setState] = useState<OverlayState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    window.electronAPI.getOverlayState().then(setState).catch(err => setError(ipcErrorMessage(err)));
  }, []);

  useEffect(() => {
    // La fenêtre est transparente : la page aussi.
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    refresh();
    const offState = window.electronAPI.onOverlayStateChanged(refresh);
    const offShown = window.electronAPI.onOverlayShown(() => {
      setError(null);
      refresh();
    });
    const offTrigger = window.electronAPI.onPixelTriggerStatus(trigger => setState(prev => (prev ? { ...prev, trigger } : prev)));
    const offTextractor = window.electronAPI.onTextractorChanged((gameId, view) =>
      setState(prev => (prev ? { ...prev, textractor: { ...prev.textractor, [gameId]: view } } : prev))
    );
    const offMacro = window.electronAPI.onMacroStatus(macro => {
      setState(prev => (prev ? { ...prev, macro } : prev));
      // Fin d'un enregistrement : la nouvelle macro arrive par l'état complet.
      if (!macro.recording) refresh();
    });
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      offState();
      offTrigger();
      offMacro();
      offTextractor();
      offShown();
      clearInterval(timer);
    };
  }, [refresh]);

  const close = () => window.electronAPI.hideOverlay();

  return (
    <div className="flex h-screen w-screen items-center justify-end bg-black/55 p-3 font-body text-text sm:p-8">
      <div className="flex max-h-full w-[440px] max-w-full flex-col gap-3 overflow-y-auto">
        <div className="flex items-center gap-3">
          <span className="flex-1"><Logo variant="horizontal" height={20} /></span>
          <span className="text-[12px] text-text-muted">
            <Trans text={t('{shift} + {tab} ou {esc} pour fermer')} values={{ shift: <span className="kbd">{t('Maj')}</span>, tab: <span className="kbd">Tab</span>, esc: <span className="kbd">{t('Échap')}</span> }} />
          </span>
          <button type="button" onClick={close} aria-label={t("Fermer l'overlay")} className="btn btn-ghost btn-icon">
            <X size={17} strokeWidth={2.5} />
          </button>
        </div>

        {state?.games.map(game => (
          <GameSection key={game.id} game={game} state={state} now={now} refresh={refresh} setError={setError} />
        ))}

        {error && <p className="m-0 text-[13px] text-danger">{error}</p>}
      </div>
    </div>
  );
}
