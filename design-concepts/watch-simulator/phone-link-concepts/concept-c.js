export function render(state, copy, h) {
  const status = copy.status[state.link];
  const linked = state.link !== 'unlinked';

  let disclosure;
  if (!linked) {
    disclosure = h('details', { class: 'help steps', 'data-action': 'help' },
      h('summary', { text: copy.stepsTitle }),
      h('ol', { class: 'support' }, copy.steps.map((step) => h('li', { text: step }))));
  } else {
    disclosure = h('details', { class: 'help' },
      h('summary', { text: copy.helpTitle }),
      state.link === 'unavailable' ? h('p', { class: 'support', text: copy.reconnect }) : null,
      h('p', { class: 'support', text: copy.offlineHelp }),
      h('p', { class: 'support', text: copy.permissions }),
      h('button', { type: 'button', class: 'action danger', 'data-action': 'unlink', text: copy.unlink }));
  }

  return h('div', { class: 'concept-root concept-c', 'data-link': state.link },
    h('div', { class: 'state-ring', 'aria-hidden': 'true' }),
    h('h2', { class: 'next-step', text: status.next }),
    h('p', { class: 'status-heading' },
      h('span', { class: 'status-dot', 'aria-hidden': 'true' }),
      h('span', { text: status.heading })),
    h('p', { class: 'support', text: status.body }),
    linked && state.pending > 0 ? h('p', { class: 'pending', text: copy.pending }) : null,
    disclosure);
}

export function confirmUnlink(state, copy, h) {
  return h('div', null,
    h('p', { text: copy.confirmBody }),
    state.pending > 0 ? h('p', { class: 'pending', text: copy.confirmPending }) : null,
    h('p', { class: 'support', text: copy.previewOnly }));
}
