import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Monitor, Send } from 'lucide-react';
import type { LanChatState } from '../../hooks/useLanChat';
import { isOwnMessage } from '../../lib/lanChat.js';
import { t, uiLocale } from '../../lib/i18n.js';

export interface ChatPanelProps {
  chat: LanChatState;
  /** Mode développeur (Paramètres) : montre l'accès d'une IA à la discussion. */
  developerMode: boolean;
}

/**
 * Discussion entre les DLSGM du réseau local : un seul salon par réseau, que
 * les PC trouvent et rejoignent tout seuls (main/lan-chat.ts) ; l'un d'eux
 * l'héberge et le suivant reprend la suite s'il s'en va. Une session Claude
 * Code peut y participer par l'API locale, réservée au mode développeur.
 */
export default function ChatPanel({ chat, developerMode }: ChatPanelProps) {
  const { status, messages } = chat;
  const role = status?.role ?? 'off';
  const [text, setText] = useState('');
  const listRef = useRef<HTMLUListElement>(null);

  const canSend = !chat.busy && text.trim() !== '' && (role === 'host' || (role === 'member' && status?.connected === true));

  // Les messages récents restent en vue.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  const submit = async () => {
    if (!canSend) return;
    const value = text;
    setText('');
    await chat.send(value);
  };

  return (
    <section className="panel flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[17px] font-bold">
            <MessageCircle size={18} strokeWidth={2.25} />
            {t('Discussion')}
            {role === 'host' && status && status.members.length > 0 && <span className="tag">{t('{n} connecté(s)', { n: status.members.length })}</span>}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-text-muted">
            {role === 'member'
              ? t("Tu es dans le salon du réseau, hébergé par {peer}. S'il s'en va, un autre PC reprend l'hébergement. Les messages ne sont pas chiffrés : à n'utiliser que sur un réseau de confiance.", { peer: status?.peerLabel ?? '' })
              : role === 'host'
                ? t("Il n'y a qu'un salon par réseau : les autres DLSGM trouvent ce PC et le rejoignent tout seuls. Il l'héberge pour l'instant ; s'il s'en va, un autre PC reprend l'hébergement. Les messages ne sont pas chiffrés : à n'utiliser que sur un réseau de confiance.")
                : t('Ce PC est invisible : personne ne peut le trouver. Rends-le visible pour discuter.')}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[13px] font-semibold">
          {t('Visible sur le réseau')}
          <input type="checkbox" className="toggle" checked={status?.enabled ?? true} disabled={chat.busy} onChange={e => chat.toggleEnabled(e.target.checked)} />
        </label>
      </div>

      {(chat.error || status?.error) && <div className="text-[13px] text-danger">{chat.error ?? status?.error}</div>}

      {role === 'host' && status && status.members.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {status.members.map((member, i) => (
            <span key={`${member}-${i}`} className="tag">
              <Monitor size={13} strokeWidth={2.25} />
              {member}
            </span>
          ))}
        </div>
      )}

      {role !== 'off' && (
        <>
          <ul ref={listRef} className="flex max-h-[360px] min-h-[160px] flex-col gap-2 overflow-y-auto rounded-md bg-bg-deep p-3" aria-live="polite">
            {messages.length === 0 && <li className="text-[13px] text-text-muted">{t('Aucun message.')}</li>}
            {messages.map(message => {
              const own = isOwnMessage(message, status?.deviceName ?? '');
              return (
                <li key={message.n} className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}>
                  <div className="text-[11px] text-text-muted">
                    {message.from} · {new Date(message.ts).toLocaleTimeString(uiLocale(), { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div className={`max-w-[80%] whitespace-pre-wrap break-words rounded-md px-3 py-2 text-[14px] ${own ? 'bg-accent/25' : 'bg-surface-2'}`}>{message.text}</div>
                </li>
              );
            })}
          </ul>
          <form
            className="flex items-end gap-2"
            onSubmit={e => {
              e.preventDefault();
              submit();
            }}
          >
            <textarea
              className="input min-h-[40px] flex-1 resize-none"
              rows={2}
              maxLength={4000}
              placeholder={role === 'member' && !status?.connected ? t('Connexion au salon…') : t('Écris un message (Entrée pour envoyer, Maj+Entrée : nouvelle ligne)')}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <button type="submit" className="btn btn-primary" disabled={!canSend}>
              <Send size={16} strokeWidth={2.25} />
              {t('Envoyer')}
            </button>
          </form>
        </>
      )}

      {developerMode && (
        <div className="flex items-start justify-between gap-4 border-t border-divider pt-4">
          <div>
            <div className="text-[14px] font-semibold">{t('Ouvrir la discussion à une IA (Claude Code)')}</div>
            <p className="mt-1 text-[12px] leading-relaxed text-text-muted">
              {t("Active une API locale (127.0.0.1, ce PC seulement) : une session Claude Code lit et écrit ici avec un jeton écrit dans « lan-chat-api.json » du dossier de données de DLSGM. Son nom apparaît comme « Claude (nom du PC) ». Désactive-la quand tu n'en as plus besoin : le jeton est alors jeté.")}
            </p>
          </div>
          <input
            type="checkbox"
            className="toggle flex-shrink-0"
            aria-label={t('Ouvrir la discussion à une IA (Claude Code)')}
            checked={status?.apiEnabled ?? false}
            disabled={chat.busy}
            onChange={e => chat.toggleApi(e.target.checked)}
          />
        </div>
      )}
    </section>
  );
}
