export function render(state, copy, h) {
  const linked = state.link !== 'unlinked';
  const fresh = state.link === 'fresh';
  const row = (label, value) => h('div', { class: 'availability-row' },
    h('span', { text: label }),
    h('span', { class: 'availability-value', text: value }));

  return h('section', { class: 'concept-root concept-b' },
    h('h2', { class: 'status-heading', text: copy.status[state.link].heading }),
    h('div', { class: 'availability' },
      row(copy.timer, copy.available),
      row(copy.workouts, state.offlineGranted && state.cacheValid ? copy.available : copy.hidden),
      row(copy.calendar, fresh && state.perms.calendar ? copy.available : copy.hidden),
      row(copy.messages, !fresh ? copy.hidden : state.perms.messages ? copy.available : copy.messagesOff)),
    linked && state.pending > 0 ? h('p', { class: 'pending', text: copy.pending }) : null,
    h('details', null,
      h('summary', { text: linked ? copy.helpTitle : copy.stepsTitle }),
      state.link === 'unavailable' ? h('p', { class: 'support', text: copy.reconnect }) : null,
      h('ol', null, copy.steps.map(step => h('li', { text: step }))),
      h('p', { class: 'support', text: copy.offlineHelp }),
      linked ? h('p', { class: 'support', text: copy.permissions }) : null,
      linked ? h('button', { type: 'button', class: 'action danger', 'data-action': 'unlink', text: copy.unlink }) : null));
}

export function confirmUnlink(state, copy, h) {
  const content = [
    h('p', { text: copy.confirmBody }),
    state.pending > 0 ? h('p', { class: 'pending', text: copy.confirmPending }) : null,
    h('p', { class: 'support', text: copy.previewOnly })
  ];

  return h('div', null, content);
}