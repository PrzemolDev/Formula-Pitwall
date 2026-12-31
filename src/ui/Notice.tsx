/** Plansza z jednym ważnym komunikatem jazdy, wspólny dla dużego i małego HUD-u. Treść wybiera app/notices.ts. */
import type { Snapshot } from '../app/game.ts';
import { Icon, Sign } from './hud/icons.tsx';

export function NoticeBar({ s }: { s: Snapshot }) {
  const { notice: n } = s;
  if (!n) return null;
  const mine = n.own && s.follow !== s.me ? 'Twój bolid: ' : '';
  return (
    <p id="notice" key={n.id} className={n.tone} role="status">
      <span className="ni">{n.icon === 'drs' ? <Sign n="drs" /> : <Icon n={n.icon} s={24} />}</span>
      <span className="nt">
        <b>
          {mine}
          {n.title}
        </b>
        {n.note && <span className="note">{n.note}</span>}
        {s.prefs.advanced && n.detail && <small>{n.detail}</small>}
      </span>
    </p>
  );
}
