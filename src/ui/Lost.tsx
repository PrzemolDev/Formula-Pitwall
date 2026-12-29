import type { Game, NetState } from '../app/game.ts';

/** Pasek w trakcie wyścigu, gdy nie ma połączenia z serwerem. */
export function Lost({ game, net }: { game: Game; net: NetState }) {
  if (net.status === 'online') return null;
  const refused = net.status === 'refused';
  return (
    <section id="lost" role="alert">
      <b>{refused ? 'Rozłączono' : 'Brak połączenia'}</b>
      <span>{refused ? net.problem : 'Twój bolid jedzie dalej w ostatnim tempie. Próbuję wrócić.'}</span>
      {refused && (
        <>
          <button className="primary" onClick={() => location.reload()}>
            Wróć tutaj
          </button>
          <button onClick={() => game.leave()}>Menu</button>
        </>
      )}
    </section>
  );
}
