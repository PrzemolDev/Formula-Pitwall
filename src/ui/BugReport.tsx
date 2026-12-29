import { useState } from 'react';
import type { Game } from '../app/game.ts';

/** Okno zgłoszenia błędu. Obraz i stan gry są już zapamiętane, więc na opis jest tyle czasu, ile trzeba. */
export function BugReport({ game, net }: { game: Game; net: boolean }) {
  const [text, setText] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const made = await game.bugReport(text);
      if (!made) return;
      const url = URL.createObjectURL(made.file);
      Object.assign(document.createElement('a'), { href: url, download: made.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setSaved(made.name);
      setFailed(false);
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section id="zgloszenie" role="dialog" aria-modal="true" aria-label="Zgłoś błąd">
      {saved ? (
        <>
          <h2>Zgłoszenie zapisane</h2>
          <p role="status">
            Plik <b>{saved}</b> jest w folderze Pobrane. Skrót Ctrl+J otwiera listę pobranych plików, a ikona folderu
            przy nazwie pokazuje go na dysku.
          </p>
          <p>Przeciągnij ten plik do rozmowy z Claude.</p>
        </>
      ) : (
        <>
          <h2>Zgłoś błąd</h2>
          <label htmlFor="opis-bledu">Co poszło nie tak?</label>
          <textarea
            id="opis-bledu"
            autoFocus
            rows={4}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Na przykład: auto przejechało przez barierę"
          />
          <p className="hint">
            Obraz i stan gry z chwili otwarcia tego okna są już zapamiętane. {net ? 'Wyścig jedzie dalej. ' : ''}
            Plik zostaje na tym komputerze, bez nazw graczy i kodu pokoju.
          </p>
          {failed && <p role="alert">Nie udało się zapisać pliku. Spróbuj jeszcze raz.</p>}
        </>
      )}
      <div className="row">
        {!saved && (
          <button type="button" className="pri" disabled={busy} onClick={() => void save()}>
            {busy ? 'Zapisuję…' : 'Zapisz zgłoszenie'}
          </button>
        )}
        <button type="button" autoFocus={saved !== null} onClick={() => game.closeReport()}>
          {saved ? 'Wróć do gry' : 'Anuluj'}
        </button>
      </div>
    </section>
  );
}
