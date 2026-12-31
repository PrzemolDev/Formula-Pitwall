/** Góra ekranu pośrodku: światła startowe, flagi, sędziowie i meta. */
import { useEffect, useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { NoticeBar } from '../Notice.tsx';
import { StewardPanel } from '../Stewards.tsx';
import { Emblem, Icon } from './icons.tsx';
import { bannerOf, finishOf, type BannerModel, type FinishModel } from './model.ts';
import { quiet } from './quiet.ts';

export function Top({ game, s }: { game: Game; s: Snapshot }) {
  const banner = bannerOf(s);
  const finish = finishOf(s);
  return (
    <div id="news">
      <Lights m={{ countdown: s.phase === 'countdown', on: s.lights, go: s.sinceStart >= 0 && s.sinceStart < 1.6 }} />
      {banner && <Banner m={banner} key={banner.title} />}
      <NoticeBar s={s} />
      <StewardPanel game={game} s={s} />
      {finish && <Finish game={game} m={finish} />}
    </div>
  );
}

const Lights = quiet(function Lights({ m }: { m: { countdown: boolean; on: number; go: boolean } }) {
  if (m.countdown)
    return (
      <section id="lights" role="status" aria-label={`Światła startowe: ${m.on} z 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={n <= m.on ? 'on' : ''}>
            <u />
            <u />
          </i>
        ))}
      </section>
    );
  return m.go ? (
    <section id="lights" className="gone" role="status">
      <b>Start!</b>
    </section>
  ) : null;
});

/** Po tylu ms duży pasek zwija się do krótkiego stanu, który zostaje, dopóki obowiązuje. */
const BIG = 6000;
const Banner = quiet(function Banner({ m }: { m: BannerModel }) {
  const [slim, setSlim] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlim(true), BIG);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p id={m.id} className={`banner ${m.kind}${slim ? ' slim' : ''}`} role="status">
      <span className="fl">
        {m.kind === 'sc' || m.kind === 'vsc' ? m.kind.toUpperCase() : <Icon n="flag" s={slim ? 20 : 32} />}
      </span>
      <span className="tx">
        <b>{m.title}</b> <span className="note">{slim ? m.brief : m.note}</span>
      </span>
    </p>
  );
});

const Finish = quiet(function Finish({ game, m }: { game: Game; m: FinishModel }) {
  return (
    <section id="watching" className={m.out ? 'finished out' : 'finished'} role="status">
      <p>
        <b>{m.title}</b>
        <small>{m.note}</small>
      </p>
      <ol>
        {m.rows.map((r) => (
          <li key={r.id} className={r.me ? 'me' : ''}>
            <b>{r.position}</b>
            <Emblem of={r.livery} small />
            <span>{r.name}</span>
            <em>{r.result}</em>
          </li>
        ))}
      </ol>
      <button className="primary" onClick={() => game.showResults(true)}>
        Wyniki
      </button>
    </section>
  );
});
