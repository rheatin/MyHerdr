// Right-click in a terminal pastes the clipboard into that terminal, then closes this menu popup.
import { View, div } from "gpui-kit";
import { props, run, closeOverlay, panes } from "herdr";

export default class PasteMenu extends View {
  init(_p, cx) {
    const p = props() ?? {};
    const tg = p.target ?? {};
    // Let the popup mount, focus the clicked terminal, then paste into it and dismiss.
    cx.timer.after(10, () => {
      if (tg.pane && panes().some(x => x.pane === tg.pane)) run("pane.focus", { pane: tg.pane });
      else if (tg.terminal) run("agent.focus", { terminal: tg.terminal });
      cx.timer.after(30, () => {
        run("terminal.paste");
        closeOverlay(p.overlay);
      });
    });
  }
  render() {
    return div().id("paste-menu");
  }
}
