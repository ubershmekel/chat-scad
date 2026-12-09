import { findParameters, replaceParameter, scaleParameter } from './scad-params.js';
import type { ScadParameter } from './scad-params.js';

/** Keeps controls focused while replacing source values and refreshing their offsets. */
export class ParamsPanel {
  private source = '';
  private parameters: ScadParameter[] = [];

  constructor(private container: HTMLElement, private onChange: (source: string) => void) {}

  private commit(index: number, value: string | number | boolean, asExpression = false) {
    const parameter = this.parameters[index];
    // An expression editor keeps accepting SCAD if its previous edit happened
    // to become a literal (for example, changing width / 2 to 5 and then to 7).
    const target: ScadParameter = asExpression ? { ...parameter, kind: 'expression', value: parameter.expression } : parameter;
    const source = replaceParameter(this.source, target, value);
    if (source === this.source) return;
    this.source = source;
    this.parameters = findParameters(source);
    this.onChange(source);
  }

  setSource(source: string) {
    this.source = source;
    this.parameters = findParameters(source);
    this.container.replaceChildren();
    if (!this.parameters.length) {
      this.container.textContent = source ? 'No top-level variables found. Add an assignment in Source, such as width = 20;.' : 'Open a model to see its parameters.';
    }
    this.parameters.forEach((parameter, index) => {
      const row = document.createElement('div');
      row.className = 'param-row';
      const label = document.createElement('label');
      const id = `param-${index}`;
      label.htmlFor = id;
      label.textContent = parameter.name;
      if (parameter.kind === 'string' && parameter.options.length) {
        const select = document.createElement('select');
        select.id = id;
        select.className = 'param-input';
        for (const value of new Set([parameter.value, ...parameter.options])) {
          const option = document.createElement('option');
          option.value = option.textContent = value;
          select.append(option);
        }
        select.value = parameter.value;
        select.onchange = () => this.commit(index, select.value);
        row.append(label, select);
        this.container.append(row);
        return;
      }
      const input = parameter.kind === 'expression' ? document.createElement('textarea') : document.createElement('input');
      input.id = id;
      input.className = 'param-input';
      input.spellcheck = false;
      row.append(label, input);

      if (parameter.kind === 'number') {
        const numeric = input as HTMLInputElement;
        numeric.type = 'number';
        numeric.step = 'any';
        numeric.value = String(parameter.value);
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '-1'; slider.max = '1'; slider.step = '0.01'; slider.value = '0';
        slider.setAttribute('aria-label', `Scale ${parameter.name}`);
        const scale = document.createElement('div');
        scale.className = 'param-scale';
        const ticks = document.createElement('div');
        ticks.className = 'param-ticks';
        ticks.setAttribute('aria-hidden', 'true');
        for (const text of ['0.5×', '1×', '2×']) {
          const tick = document.createElement('span'); tick.textContent = text; ticks.append(tick);
        }
        scale.append(slider, ticks);
        row.append(scale);
        let baseline = parameter.value;
        const recenter = () => {
          slider.value = '0';
          slider.disabled = baseline === 0;
          slider.title = baseline === 0 ? 'Enter a nonzero number to scale it.' : '';
          slider.setAttribute('aria-valuetext', `1× (${baseline})`);
        };
        const apply = () => {
          if (!numeric.value.trim() || !Number.isFinite(numeric.valueAsNumber)) {
            numeric.setCustomValidity('Enter a finite number.'); numeric.reportValidity(); return;
          }
          numeric.setCustomValidity('');
          baseline = numeric.valueAsNumber;
          this.commit(index, baseline);
          recenter();
        };
        numeric.oninput = () => numeric.setCustomValidity('');
        numeric.onchange = apply;
        numeric.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } };
        slider.oninput = () => {
          const position = Number(slider.value);
          const value = scaleParameter(baseline, position);
          numeric.value = String(value);
          numeric.setCustomValidity('');
          slider.setAttribute('aria-valuetext', `${Math.pow(2, position).toFixed(2)}× (${value})`);
        };
        slider.onchange = apply;
        slider.onpointercancel = () => { numeric.value = String(baseline); recenter(); };
        recenter();
      } else if (parameter.kind === 'boolean') {
        const checkbox = input as HTMLInputElement;
        checkbox.type = 'checkbox';
        checkbox.checked = parameter.value;
        checkbox.onchange = () => this.commit(index, checkbox.checked);
      } else {
        input.value = parameter.value;
        if (input instanceof HTMLTextAreaElement) {
          input.rows = 2;
          input.setAttribute('aria-description', 'OpenSCAD expression');
        } else {
          input.type = 'text';
        }
        const apply = () => {
          if (parameter.kind === 'expression' && !input.value.trim()) {
            input.setCustomValidity('Enter an OpenSCAD expression.'); input.reportValidity(); return;
          }
          input.setCustomValidity('');
          try { this.commit(index, input.value, parameter.kind === 'expression'); }
          catch (error) { input.setCustomValidity(error instanceof Error ? error.message : String(error)); input.reportValidity(); }
        };
        input.oninput = () => input.setCustomValidity('');
        input.onchange = apply;
        input.onkeydown = event => {
          if (event.key === 'Enter' && (!(input instanceof HTMLTextAreaElement) || event.ctrlKey || event.metaKey)) {
            event.preventDefault(); apply();
          }
        };
      }
      this.container.append(row);
    });
  }
}
