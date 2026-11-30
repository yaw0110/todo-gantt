// 键盘：⌘Z 撤销；Esc 依次收月历 → 菜单 → 框选；框选后回车 / Delete 删除；N / ← → / T / D / W
import { calendarOpen, closeCalendar } from '../calendar.js';

export function setupKeys(app, { editor, selection, topbar, quick }) {
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !typing && !editor.isOpen) {
      e.preventDefault();
      app.undo();
      return;
    }
    if (e.key === 'Escape') {
      if (calendarOpen()) {
        e.preventDefault(); // 在编辑框里按 Esc 只收月历，不关编辑框
        closeCalendar();
        return;
      }
      if (topbar.menuOpen) return topbar.closeMenu();
      if (selection.active && !editor.isOpen) return selection.clear();
    }
    if (['Enter', 'Delete', 'Backspace'].includes(e.key) && selection.active && !typing && !editor.isOpen && !e.isComposing) {
      e.preventDefault();
      selection.remove();
      return;
    }
    if (typing || editor.isOpen || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'n') {
      e.preventDefault();
      quick.focus();
    } else if (k === 'arrowleft') topbar.prev();
    else if (k === 'arrowright') topbar.next();
    else if (k === 't') topbar.today();
    else if (k === 'd') app.store.setSettings({ view: 'day' });
    else if (k === 'w') app.store.setSettings({ view: 'week' });
    else if (k === 'r') app.store.setSettings({ view: 'report' });
  });
}
