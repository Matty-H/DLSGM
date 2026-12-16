import { VPN_PRESETS, selectVpnService, vpnService, type ProxyForm as ProxyFormValue, type VpnPresetId } from '../../lib/proxyForm.js';
import ProxyForm from '../ProxyForm/ProxyForm';
import { msg, t, tr } from '../../lib/i18n.js';

const PRESET_HELP: Record<VpnPresetId, { text: string; username: string }> = {
  'pia-jp': {
    text: msg("Identifiants de ton compte PIA (ceux de l'application et de l'extension de navigateur). Le VPN de la machine n'est pas touché : seul DLSGM passe par le Japon."),
    username: msg('Identifiant PIA (p1234567)')
  }
};

export interface VpnServiceProps {
  value: ProxyFormValue;
  /** Formulaire de l'adresse enregistrée. */
  stored: ProxyFormValue;
  onChange: (value: ProxyFormValue) => void;
}

/** Service par lequel DLSGM joint DLsite : aucun, un service préréglé, ou un proxy saisi à la main. */
export default function VpnService({ value, stored, onChange }: VpnServiceProps) {
  const service = vpnService(value);
  const options = [
    { id: 'none' as const, label: t('Aucun') },
    ...VPN_PRESETS.map(preset => ({ id: preset.id, label: tr(preset.name) })),
    { id: 'custom' as const, label: t('Autre proxy') }
  ];
  const set = (patch: Partial<ProxyFormValue>) => onChange({ ...value, ...patch });

  return (
    <div className="flex flex-col gap-2">
      <div className="seg self-start" role="group" aria-label={t('Service VPN ou proxy')}>
        {options.map(option => (
          <button key={option.id} type="button" aria-pressed={service === option.id} onClick={() => onChange(selectVpnService(option.id, value, stored))} className="seg-opt">
            {option.label}
          </button>
        ))}
      </div>

      {service === 'custom' && <ProxyForm value={value} onChange={onChange} storedType={stored.type} />}

      {service !== 'none' && service !== 'custom' && (
        <>
          <p className="m-0">{tr(PRESET_HELP[service].text)}</p>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder={tr(PRESET_HELP[service].username)}
              aria-label={tr(PRESET_HELP[service].username)}
              autoComplete="off"
              spellCheck={false}
              value={value.username}
              onChange={e => set({ username: e.target.value.trim() })}
            />
            <input
              className="input flex-1"
              type="password"
              placeholder={value.hasStoredPassword ? t('Enregistré (vide = inchangé)') : t('Mot de passe')}
              aria-label={t('Mot de passe')}
              autoComplete="new-password"
              value={value.password}
              onChange={e => set({ password: e.target.value })}
            />
          </div>
        </>
      )}
    </div>
  );
}
