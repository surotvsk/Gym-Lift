export function render(state, copy, h) {
  const linked = state.link !== 'unlinked';
  const status = copy.status[state.link];

  return h('section', { class: 'concept-root concept-a' },
    h('p', { class: 'support', text: copy.title }),
    h('h2', { class: 'status-heading' },
      h('span', { class: 'status-dot', 'aria-hidden': 'true' }),
      h('span', { text: status.heading })
    ),
    linked && state.pending > 0
      ? h('p', { class: 'pending', text: copy.pending })
      : null,
    h('p', { class: 'support', text: status.body }),
    h('details', null,
      h('summary', {
        class: 'action',
        text: linked ? copy.helpTitle : copy.stepsTitle
      }),
      state.link === 'unavailable'
        ? h('p', { class: 'support', text: copy.reconnect })
        : null,
      linked ? h('h3', { text: copy.stepsTitle }) : null,
      h('ol', null, copy.steps.map(step => h('li', { text: step }))),
      h('p', { class: 'support', text: copy.offlineHelp }),
      linked ? h('p', { class: 'support', text: copy.permissions }) : null,
      linked
        ? h('button', {
          type: 'button',
          class: 'action danger',
          'data-action': 'unlink',
          text: copy.unlink
        })
        : null
    )
  );
}

export function confirmUnlink(state, copy, h) {
  return h('div', null,
    h('p', { text: copy.confirmBody }),
    state.pending > 0
      ? h('p', { class: 'pending', text: copy.confirmPending })
      : null,
    h('p', { class: 'support', text: copy.previewOnly })
  );
}
