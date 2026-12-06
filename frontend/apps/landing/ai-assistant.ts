import { initAiOrbit } from './ai-orbit';
import { initRotatingPhrases, initScrollReveals } from './motion';

initScrollReveals();
initRotatingPhrases();

const orbitHero = document.querySelector<HTMLElement>('[data-ai-orbit]');
if (orbitHero) {
  initAiOrbit(orbitHero);
}

const tabList = document.querySelector<HTMLElement>('.ai-demo-tabs');

if (tabList) {
  const tabs = [...tabList.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls') ?? ''));

  function activateTab(index: number, moveFocus = false): void {
    tabs.forEach((tab, tabIndex) => {
      const selected = tabIndex === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = panels[tabIndex];
      if (panel) panel.hidden = !selected;
      if (selected && moveFocus) tab.focus();
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activateTab(index));
    tab.addEventListener('keydown', event => {
      let nextIndex: number;
      switch (event.key) {
        case 'ArrowLeft':
          nextIndex = (index - 1 + tabs.length) % tabs.length;
          break;
        case 'ArrowRight':
          nextIndex = (index + 1) % tabs.length;
          break;
        case 'Home':
          nextIndex = 0;
          break;
        case 'End':
          nextIndex = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      activateTab(nextIndex, true);
    });
  });

  tabList.hidden = false;
}

const stockForm = document.querySelector<HTMLFormElement>('[data-stock-form]');
const stockResult = document.querySelector<HTMLElement>('[data-stock-result]');
const stockCancel = document.querySelector<HTMLButtonElement>('[data-stock-cancel]');
const stockReset = document.querySelector<HTMLButtonElement>('[data-stock-reset]');
const stockConfirm = stockForm?.querySelector<HTMLButtonElement>('button[type="submit"]');

if (stockForm && stockConfirm && stockCancel && stockResult && stockReset) {
  const items = [...stockForm.querySelectorAll<HTMLInputElement>('input[name="item"]')];
  const selectedItems = () => items.filter(item => item.checked).map(item => item.value);

  const updateConfirm = () => {
    const count = selectedItems().length;
    stockConfirm.disabled = count === 0;
    stockConfirm.textContent = `確認套用（${count} 項）`;
  };

  const showResult = (message: string) => {
    stockForm.hidden = true;
    stockResult.textContent = message;
    stockReset.hidden = false;
    stockReset.focus();
  };

  stockForm.addEventListener('change', updateConfirm);
  stockForm.addEventListener('submit', event => {
    event.preventDefault();
    const selected = selectedItems();
    if (selected.length > 0) showResult(`模擬完成：已將${selected.join('、')}標示為今日售完。`);
  });
  stockCancel.addEventListener('click', () => showResult('已取消示範提案。'));
  stockReset.addEventListener('click', () => {
    stockForm.reset();
    updateConfirm();
    stockForm.hidden = false;
    stockResult.textContent = '';
    stockReset.hidden = true;
    items[0]?.focus();
  });
}
