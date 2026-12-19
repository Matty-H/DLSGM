import { useEffect, useRef, useState } from 'react';
import { LogOut, MessageCircle, Monitor, Send } from 'lucide-react';
import type { LanChatState } from '../../hooks/useLanChat';
import type { LanShareState } from '../../hooks/useLanShare';
import { isOwnMessage } from '../../lib/lanChat.js';
import { parseLanAddress } from '../../lib/lanShare.js';
import { t, uiLocale } from '../../lib/i18n.js';

export interface ChatPanelProps {
  chat: LanChatState;
  share: LanShareState;
}

/**
 * Discussion entre les DLSGM du réseau local : le PC qui a ouvert la
 * réception est le salon (même code que pour les jeux), les autres le
 * rejoignent. Une session Claude Code peut y participer par l'API locale.
 */
export default function ChatPanel({ chat, share }: ChatPanelProps) {
  const { status, messages } = chat;
  const role = status?.role ?? 'off';
  const [text, setText] = useState('');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const listRef = useRef<HTMLUListElement>(null);

  const target = parseLanAddress(address);
  const canJoin = !chat.busy && target !== null && /^\d{6}$/.test(code);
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
    <section className="panel flex flex-col gap-4 p-5 lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[17px] font-bold">
            <MessageCircle size={18} strokeWidth={2.25} />
            {t('Discussion')}
            {role === 'host' && status && status.members.length > 0 && (
              <span className="tag">{t('{n} connecté(s)', { n: status.members.length })}</span>
            )}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-text-muted">
            {role === 'host'
              ? t('Ce PC est le salon : les PC qui entrent le code de la réception ci-dessus peuvent discuter ici.')
              : role === 'member'
                ? t('Connecté au salon {peer}.', { peer: status?.peerLabel ?? '' })
                : t("Ouvre la réception (à gauche) pour créer un salon, ou rejoins celui d'un autre PC. Les messages ne sont pas chiffrés : à n'utiliser que sur un réseau de confiance.")}
          </p>
        </div>
        {role === 'member' && (
          <button type="button" className="btn btn-ghost" onClick={chat.leave} disabled={chat.busy}>
            <LogOut size={15} strokeWidth={2.25} />
            {t('Quitter le salon')}
          </button>
        )}
      </div>

      {(chat.error || (role === 'member' && status?.error)) && <div className="text-[13px] text-danger">{chat.error ?? status?.error}</div>}
      {role === 'off' && status?.error && <div className="text-[13px] text-danger">{status.error}</div>}

      {role === 'off' && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="field min-w-[220px] flex-1">
            <label htmlFor="chat-address">{t('PC du salon')}</label>
            <div className="flex flex-wrap items-center gap-2">
              {share.peers.map(peer => {
                const value = `${peer.host}:${peer.port}`;
                return (
                  <button key={value} type="button" className={`tag cursor-pointer ${address === value ? 'tag-accent' : ''}`} onClick={() => setAddress(value)} title={value}>
                    <Monitor size={13} strokeWidth={2.25} />
                    {peer.name}
                  </button>
                );
              })}
            </div>
            <input id="chat-address" className="input mt-2" placeholder={t('Adresse (ex: 192.168.1.20:47821)')} value={address} onChange={e => setAddress(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="chat-code">{t('Code du salon')}</label>
            <input
              id="chat-code"
              className="input w-[160px] tracking-[0.2em] tabular-nums"
              inputMode="numeric"
              autoComplete="off"
              placeholder="000000"
              value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
          <button type="button" className="btn btn-primary" disabled={!canJoin} onClick={() => target && chat.join(target.host, target.port, code)}>
            {t('Rejoindre')}
          </button>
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
          aria-label={t("Ouvrir la discussion à une IA (Claude Code)")}
          checked={status?.apiEnabled ?? false}
          disabled={chat.busy}
          onChange={e => chat.toggleApi(e.target.checked)}
        />
      </div>
    </section>
  );
}
