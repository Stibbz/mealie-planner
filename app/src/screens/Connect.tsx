import { useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { useApp } from '../state';

function Hero() {
  return (
    <div className="connect-hero">
      <svg viewBox="0 0 390 270" preserveAspectRatio="xMidYMid slice" width="100%" height="270" aria-hidden="true">
        <rect width="390" height="270" fill="#2B1C15" />
        <path d="M0 60 C120 52 260 72 390 62 M0 150 C140 140 250 164 390 152 M0 236 C110 226 270 250 390 240" stroke="#000" strokeOpacity="0.2" strokeWidth="2" fill="none" />
        <circle cx="232" cy="160" r="150" fill="#000" fillOpacity="0.45" />
        <circle cx="222" cy="148" r="144" fill="#EDE5D8" />
        <circle cx="222" cy="148" r="108" fill="#C9502F" />
        <circle cx="206" cy="136" r="70" fill="#E58A5C" fillOpacity="0.75" />
        <circle cx="250" cy="120" r="8" fill="#F2E2B4" />
        <circle cx="190" cy="170" r="6" fill="#557F3E" />
        <circle cx="240" cy="190" r="9" fill="#F2E2B4" />
        <circle cx="180" cy="110" r="5" fill="#557F3E" />
        <circle cx="270" cy="160" r="6" fill="#557F3E" />
        <circle cx="46" cy="54" r="58" fill="#EDE5D8" />
        <circle cx="46" cy="54" r="44" fill="#F2E2B4" />
        <rect y="180" width="390" height="90" fill="#14110F" fillOpacity="0.55" />
      </svg>
      <div className="connect-brand">
        <span className="brand-mark">
          <Icon name="pan" size={18} stroke={2.2} />
        </span>
        <span>
          Keukenkast <span className="brand-sub">voor Mealie</span>
        </span>
      </div>
    </div>
  );
}

const PITCH = [
  { icon: 'jar', title: 'Voorraad', text: 'Vink aan wat je hebt; vaste ingrediënten tellen altijd mee.' },
  { icon: 'sparkle', title: 'Suggesties', text: 'Je recepten uit Mealie, gesorteerd op wat je al in huis hebt.' },
  { icon: 'calendar', title: 'Weekplanner', text: 'Plan de week en krijg één boodschappenlijst voor alles wat ontbreekt.' },
] as const;

function DeskPanel() {
  return (
    <div className="connect-panel">
      <Hero />
      <div className="connect-pitch">
        <p className="display-28">Kook met wat je in huis hebt.</p>
        <ul>
          {PITCH.map((p) => (
            <li key={p.title}>
              <span className="pitch-ic">
                <Icon name={p.icon} size={20} stroke={2} />
              </span>
              <span className="pitch-text">
                <strong>{p.title}</strong>
                <span>{p.text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Connect() {
  const { s, set, connect, desktop } = useApp();
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [tok, setTok] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!s.connecting) void connect(user, pw, tok);
  };
  const login = s.auth === 'login';
  return (
    <div className="screen-scroll connect-scroll">
      <div className={desktop ? 'connect-card connect-split' : 'connect-card'}>
        {desktop ? <DeskPanel /> : <Hero />}
        <form className={desktop ? 'connect-body connect-form' : 'connect-body'} onSubmit={submit}>
          <div>
            {desktop && <p className="eyebrow">Stap 1 van 2</p>}
            <h1 className="display-30">Verbind met je Mealie</h1>
            <p className="lede">
              {desktop
                ? 'Log in met je Mealie-account. Recepten maak en bewerk je in Mealie; deze app leest alleen mee.'
                : 'Log in met je Mealie-account. Daarna zie je wat je kunt koken met wat je in huis hebt.'}
            </p>
          </div>
          <div className="stack-16">
            <div>
              <label htmlFor="psrv" className="field-label">
                Adres van je Mealie-server
              </label>
              <input
                id="psrv"
                className="field"
                type="url"
                inputMode="url"
                autoComplete="url"
                value={s.server}
                onChange={(e) => set({ server: e.target.value })}
                placeholder="https://mealie.voorbeeld.nl"
              />
            </div>
            <div role="tablist" aria-label="Manier van inloggen" className="seg seg-lg">
              <button type="button" role="tab" aria-selected={login} onClick={() => set({ auth: 'login' })}>
                Inloggen
              </button>
              <button type="button" role="tab" aria-selected={!login} onClick={() => set({ auth: 'token' })}>
                API-token
              </button>
            </div>
            {login ? (
              <>
                <div>
                  <label htmlFor="pusr" className="field-label">
                    Mealie-e-mail of -gebruikersnaam
                  </label>
                  <input id="pusr" className="field" type="text" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="ppw" className="field-label">
                    Mealie-wachtwoord
                  </label>
                  <input id="ppw" className="field" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                </div>
                <p className="hint">
                  Dit zijn je gegevens van Mealie zelf. Log je daar met Authentik in en heb je geen wachtwoord? Stel er een in via Mealie › Profiel, of gebruik een API-token.
                </p>
              </>
            ) : (
              <div>
                <label htmlFor="ptok" className="field-label">
                  API-token
                </label>
                <input id="ptok" className="field" type="password" placeholder="Plak je token" value={tok} onChange={(e) => setTok(e.target.value)} />
                <p className="hint">Maak een token aan in Mealie onder Profiel › API-tokens.</p>
              </div>
            )}
            <button type="submit" className="btn-primary btn-52" aria-busy={s.connecting}>
              {s.connecting ? (
                <>
                  <Icon name="refresh" size={18} stroke={2.2} />
                  Recepten ophalen…
                </>
              ) : (
                <>
                  <Icon name="link" size={18} stroke={2.2} />
                  Verbinden
                </>
              )}
            </button>
            {s.connectError && (
              <p role="alert" className="connect-error">
                {s.connectError}
              </p>
            )}
            <p className="fineprint">
              Recepten maak en bewerk je in Mealie. Wat je in huis hebt en je boodschappen deel je met je huishouden.
            </p>
            </div>
        </form>
      </div>
    </div>
  );
}
