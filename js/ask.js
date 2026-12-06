// Ask Harrison — placeholder until the chat is reconnected to the shipped question bank (Part 8).
import { render } from './app.js';

export function askScreen() {
  render(`<div class="card center">
    <img src="icons/harrison.svg" alt="" class="hb-av" style="width:72px;height:72px">
    <h1>Ask Harrison</h1>
    <p><b>Ask Harrison ab naye sawal-bank se judega — jaldi.</b></p>
    <p class="muted small">Tab tak games khelo: har sawal ke saath uska source (naam + link) dikhta hai.</p>
    <a class="btn" href="#/play/medirunner/bank:all/all">▶ Quick Play</a>
    <a class="btn secondary" href="#/games">🎮 All games</a>
  </div>`);
}
