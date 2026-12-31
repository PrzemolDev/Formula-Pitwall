/**
 * HUD wyścigu w wariancie C: lewa kolumna to kolejność i własny bolid, prawa to mapa i radio, środek u dołu polecenia,
 * a środek obrazu zostaje wolny. Niczego nie liczy: czyta migawkę gry i wydaje te same polecenia co klawiatura.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { keyName } from '../../app/keys.ts';
import { Car } from './Car.tsx';
import { Commands, Duel, Now, PitBox, PitNote, StopBoard, Summary, Watching } from './Dock.tsx';
import { Gaps } from './Gaps.tsx';
import { Icon } from './icons.tsx';
import { layoutOf } from './layout.ts';
import { Mini, Tools } from './Map.tsx';
import {
  commandsOf,
  done,
  duelOf,
  gapsOf,
  mine,
  nowOf,
  passing,
  pitNotes,
  pitTile,
  planOf,
  stopOf,
  sumOf,
  towerOf,
  type DuelModel,
} from './model.ts';
import { RadioPanel } from './Radio.tsx';
import { SessionRun, SessionTower } from '../Session.tsx';
import { Strategy } from './Strategy.tsx';
import { Top } from './Top.tsx';
import { Tower } from './Tower.tsx';
import './hud.css';

/** Pasek walki zostaje jeszcze przez chwilę po powiększeniu odstępu, żeby nie migał (ms). */
const DUEL_HOLD = 900;
function useDuel(now: DuelModel | null, drop: boolean): DuelModel | null {
  const [held, hold] = useState<DuelModel | null>(null);
  const latest = useRef(now);
  latest.current = now;
  const on = now !== null;
  useEffect(() => {
    if (on || !latest.current) {
      if (on) hold(latest.current);
      const timer = on ? undefined : setTimeout(() => hold(null), DUEL_HOLD);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [on]);
  const last = useRef<DuelModel | null>(null);
  if (now) last.current = now;
  return now ?? (held && !drop ? last.current : null);
}

const quietMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Hud({ game, s, width, height }: { game: Game; s: Snapshot; width: number; height: number }) {
  const { zoom, compact, wide } = layoutOf(width, height, s.prefs.scale);
  const { advanced, captions } = s.prefs;
  const calm = s.prefs.calm || quietMotion();
  const me = mine(s);
  const over = done(me);
  const watching = s.follow !== s.me && !over;

  const [open, setOpen] = useState(false);
  const plan = open ? planOf(s) : null;
  const possible = planOf(s) !== null;
  // panel nie może wrócić sam, gdy wybór przestał być możliwy
  useEffect(() => {
    if (!possible) setOpen(false);
  }, [possible]);
  const toggle = (): void => setOpen((was) => !was && possible);

  const racing = passing(s, game.track.length);
  const duel = useDuel(duelOf(s), racing.quiet || racing.ban !== null || watching);
  const news = s.message && s.phase !== 'countdown' ? s.message : null;
  const radio = (
    <RadioPanel
      {...{ game, calm, paused: s.paused, plan: () => setOpen(possible) }}
      m={{
        note: s.radio && captions ? (s.radioLog[0] ?? null) : null,
        log: s.hud ? s.radioLog : [],
        again: s.radioAgain,
        plan: possible && s.hud,
      }}
    />
  );
  const shell = `vc${compact ? ' compact' : ''}${wide ? ' wide' : ''}${advanced ? ' adv' : ''}${calm ? ' calm' : ''}`;
  const style = { zoom, '--vw': `${(width / zoom).toFixed(0)}px` } as CSSProperties;

  if (!s.hud)
    return (
      <div className={shell}>
        <div className="in" style={style}>
          <Top game={game} s={s} />
          <div id="right">
            <button
              className="showhud"
              onClick={() => game.toggleHud()}
              title={`Pokaż interfejs (F1 lub ${keyName(s.keys.hud)})`}
            >
              <Icon n="eye" /> Pokaż panele
            </button>
            {radio}
          </div>
          {news && (
            <div id="mid">
              <div className="now">
                <p id="battle" className={news.tone} role="status">
                  <b>{news.text}</b>
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    );

  const v = s.session;
  const stop = stopOf(s);
  const sum = sumOf(s);
  const note = plan ? null : (pitNotes(s)[0] ?? null);
  const gaps = advanced ? gapsOf(s) : null;
  return (
    <div id="hud" className={shell}>
      <div className="in" style={style}>
        <div id="left">
          {v ? (
            <SessionTower {...{ game, s, v, small: false }} />
          ) : (
            <Tower game={game} m={towerOf(s, compact)} calm={calm} />
          )}
          <Car s={s} />
        </div>
        <div id="right">
          <div id="maps">
            {/* z widoku całego toru mapa nic by nie dodała, a zasłania kawałek trasy */}
            {s.shot === 'own' && <Mini {...{ game, s, compact }} />}
            <Tools game={game} s={s} />
          </div>
          {radio}
        </div>
        {gaps && !compact && !v && <Gaps m={gaps} strip={false} />}
        <Top game={game} s={s} />
        <div id="mid">
          {v ? (
            <>
              {news && (
                <p id="battle" className={`${news.tone} ses-news`} role="status">
                  <b>{news.text}</b>
                </p>
              )}
              <SessionRun {...{ game, s, v, small: false }} />
            </>
          ) : (
            <>
              {!plan && duel && !stop && <Duel m={duel} />}
              {stop && <StopBoard m={stop} />}
              {!stop && !plan && sum && <Summary m={sum} />}
              <div className="row2">
                {gaps && compact && !plan && <Gaps m={gaps} strip />}
                {note && <PitNote m={{ text: note.text, tone: note.tone }} />}
              </div>
              <div id="dock">
                {watching ? (
                  <Watching {...{ game, s, news }} />
                ) : (
                  <Now m={nowOf(s, game.track.length)} news={news && { ...news, time: 0 }} />
                )}
                <div className="barc">
                  <Commands game={game} m={commandsOf(s)} />
                  <section id="pit" data-edge="bottom" aria-label="Boksy">
                    <PitBox {...{ game, m: pitTile(s), open: plan !== null, toggle }} />
                    {plan && <Strategy {...{ game, m: plan, close: () => setOpen(false) }} />}
                  </section>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
