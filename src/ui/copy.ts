/** Kopiuje tekst do schowka. Zwraca false, gdy przeglądarka na to nie pozwala i tekst trzeba skopiować ręcznie. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // w grze przez sieć adres zaczyna się od http i nowy schowek jest wyłączony, ale starsza metoda nadal działa
    const field = document.createElement('textarea');
    field.value = text;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    return ok;
  }
}
