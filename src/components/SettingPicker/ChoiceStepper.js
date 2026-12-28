// Keep the choice buttons as the pointer targets and accessible selection.
// Only the current choice is a remote stop. The arrows are pointer shortcuts.
export default class ChoiceStepper {
    constructor(container, choices, translate, select) {
        this.choices = choices;
        this.select = select;
        container.setAttribute('role', 'group');
        container.setAttribute('aria-labelledby', 'setting-picker-title');
        const hint = document.createElement('span');
        hint.id = 'setting-picker-keys';
        hint.className = 'setting-picker__announcement';
        hint.textContent = translate('choiceKeys');
        container.append(hint);
        for (const { button } of choices) button.setAttribute('aria-describedby', hint.id);
        const bar = document.createElement('div');
        bar.className = 'choice-stepper__bar';
        this.label = document.createElement('span');
        this.label.setAttribute('aria-hidden', 'true');
        this.previous = this._arrow(translate('previousChoice'), -1);
        this.next = this._arrow(translate('nextChoice'), 1);
        bar.append(this.previous, this.label, this.next);
        container.classList.add('choice-stepper');
        container.append(bar);
    }

    _arrow(label, delta) {
        const arrow = document.createElement('button');
        arrow.type = 'button';
        arrow.tabIndex = -1;
        arrow.className = 'choice-stepper__arrow';
        arrow.setAttribute('aria-label', label);
        arrow.addEventListener('mousedown', event => event.preventDefault());
        arrow.addEventListener('click', () => this.move(delta));
        return arrow;
    }

    move(delta) {
        const choice = this.choices[this.index + delta];
        if (choice) this.select(choice);
    }

    update(value) {
        this.index = this.choices.findIndex(choice => choice.value === value);
        this.label.textContent = this.choices[this.index].label;
        this.previous.setAttribute('aria-disabled', String(this.index === 0));
        this.next.setAttribute('aria-disabled', String(this.index === this.choices.length - 1));
        for (const [index, choice] of this.choices.entries()) {
            choice.button.tabIndex = index === this.index ? 0 : -1;
        }
    }
}
