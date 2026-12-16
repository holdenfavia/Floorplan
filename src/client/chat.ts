import { CHAT_KEEP, CHAT_MAX_LENGTH, type ChatLine } from '../sim/chat';
import { TEAM_NAMES } from '../sim/tuning';
import { key } from './keybinds';

/** How long a new message stays on screen during a match before it fades out (ms). */
const SHOW_FOR = 9000;

/**
 * The chat box. One box moves between two homes:
 * - the lobby: sits in the side bar under the teams, always open, with the full history;
 * - a match: floats at the bottom left over the game. New lines show for a few seconds and fade.
 *   . (all) or , (team) opens it to type (rebindable); Enter sends, Esc closes.
 * Messages are always shown with textContent, never as HTML, so nobody can inject markup.
 */
export class ChatBox {
  readonly root: HTMLDivElement;
  private readonly log: HTMLDivElement;
  private readonly form: HTMLFormElement;
  private readonly input: HTMLInputElement;
  private readonly toButton: HTMLButtonElement;
  private teamOnly = false;
  private typing = false;
  private inGame = false;
  /** Free-for-all: no team chat, the All / Team button hides. */
  ffa = false;
  /** Set by main.ts: sends a message to the server. */
  onSend: (text: string, team: boolean) => void = () => {};
  /** Set by main.ts: runs when the box closes in a match (to put keyboard focus back on the game). */
  onClose: () => void = () => {};

  constructor() {
    this.root = el('div', 'chat');
    this.root.hidden = true;
    this.log = el('div', 'chat-log');
    this.log.setAttribute('role', 'log');
    this.log.setAttribute('aria-live', 'polite');
    this.form = el('form', 'chat-form');
    this.toButton = el('button', 'chat-to');
    this.toButton.type = 'button';
    this.toButton.title = 'Who hears you: everyone, or just your team';
    this.input = el('input', 'chat-input');
    this.input.maxLength = CHAT_MAX_LENGTH;
    this.input.autocomplete = 'off';
    this.input.enterKeyHint = 'send';
    this.input.setAttribute('aria-label', 'Chat message');
    this.form.append(this.toButton, this.input);
    this.root.append(this.log, this.form);
    document.body.append(this.root);

    this.toButton.addEventListener('click', () => { this.setTeam(!this.teamOnly); this.input.focus(); });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.input.value.trim();
      if (text) this.onSend(text, this.teamOnly && !this.ffa);
      this.input.value = '';
      if (this.inGame) this.close();
    });
    this.input.addEventListener('keydown', (e) => {
      // Keep keys you type away from the game (Esc would open the menu, Tab the scoreboard...).
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.input.value = ''; if (this.inGame) this.close(); else this.input.blur(); }
      if (e.key === 'Tab' && !this.ffa) { e.preventDefault(); this.setTeam(!this.teamOnly); } // Tab flips All / Team
    });
    this.input.addEventListener('blur', () => { if (this.inGame && this.typing) setTimeout(() => { if (document.activeElement !== this.input) this.close(); }, 0); });
    this.setTeam(false);
  }

  /** Is the player typing a message right now? (The game ignores keys while they are.) */
  get isTyping(): boolean { return this.typing; }

  /** Shows the box in the lobby side bar (always open). */
  showInLobby(home: HTMLElement): void {
    this.inGame = false;
    this.typing = false;
    home.append(this.root);
    this.root.hidden = false;
    this.root.className = 'chat chat-lobby';
    this.input.placeholder = `Say something (${key('chat')} to type)`;
    for (const line of this.log.children) line.classList.remove('faded');
    this.syncTeamButton();
    this.scrollDown();
  }

  /** Floats the box over the match. top: put it at the top left (touch controls use the bottom left). */
  showInGame(top: boolean): void {
    this.inGame = true;
    document.body.append(this.root);
    this.root.hidden = false;
    this.root.className = `chat chat-game${top ? ' chat-top' : ''}`;
    this.input.placeholder = 'Say something, Enter to send, Esc to cancel';
    this.close();
    // Lines that are already old don't pop back up.
    const now = performance.now();
    for (const line of this.log.children as HTMLCollectionOf<HTMLElement>) line.classList.toggle('faded', now - Number(line.dataset.at) > SHOW_FOR);
  }

  /** Training range, home screen: no chat. */
  hide(): void {
    this.typing = false;
    this.inGame = false;
    this.root.hidden = true;
    this.input.blur();
  }

  /** Clears the history, e.g. when you leave a lobby. */
  clear(): void { this.log.replaceChildren(); }

  /** Starts typing (. everyone, , team). */
  open(team: boolean): void {
    if (this.root.hidden) return;
    this.setTeam(team && !this.ffa);
    this.typing = true;
    this.root.classList.add('open');
    this.scrollDown();
    this.input.focus();
  }

  private close(): void {
    const was = this.typing;
    this.typing = false;
    this.root.classList.remove('open');
    if (document.activeElement === this.input) this.input.blur();
    this.scrollDown();
    if (was && this.inGame) this.onClose();
  }

  /** Adds a line from the server. */
  add(line: ChatLine): void {
    const row = el('div', line.from ? 'chat-line' : 'chat-line chat-notice');
    row.dataset.at = String(performance.now());
    if (line.from) {
      if (line.team) row.append(el('span', 'chat-tag', '[Team] '));
      const name = el('span', `chat-name${line.fromTeam === 0 ? ' chat-blue' : line.fromTeam === 1 ? ' chat-orange' : ''}`, line.from);
      if (line.fromTeam >= 0) name.title = `${TEAM_NAMES[line.fromTeam]} team`;
      row.append(name, el('span', 'chat-sep', ': '), el('span', 'chat-text', line.text));
    } else {
      row.textContent = line.text;
    }
    this.log.append(row);
    while (this.log.children.length > CHAT_KEEP) this.log.firstElementChild!.remove();
    if (this.inGame) setTimeout(() => row.classList.add('faded'), SHOW_FOR);
    this.scrollDown();
  }

  private setTeam(team: boolean): void {
    this.teamOnly = team && !this.ffa;
    this.syncTeamButton();
  }

  private syncTeamButton(): void {
    if (this.ffa) this.teamOnly = false;
    this.toButton.hidden = this.ffa;
    this.toButton.textContent = this.teamOnly ? 'Team' : 'All';
    this.toButton.classList.toggle('team', this.teamOnly);
    this.root.classList.toggle('to-team', this.teamOnly);
  }

  private scrollDown(): void { this.log.scrollTop = this.log.scrollHeight; }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
