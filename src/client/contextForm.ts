import {
  COMMUTE_LABELS,
  CONSTRAINT_LABELS,
  FOCUS_LABELS,
  HEATING_LABELS,
  HOUSEHOLD_LABELS,
  PURIFIER_LABELS,
  TIME_WINDOW_LABELS,
} from '../shared/labels.ts';
import type { UserContext } from '../shared/types.ts';
import { parseUserContext, validateLocation } from '../shared/validation.ts';
import { h } from './dom.ts';

export interface FormResult {
  context: UserContext;
  remember: boolean;
  errors: { location?: string };
}

/** Pure: turns submitted form data into a validated context plus any field errors. */
export function parseContextForm(data: FormData): FormResult {
  const location = validateLocation(data.get('location') ?? '');
  const commute = data.get('commute');
  const context = parseUserContext({
    location: location.ok ? location.value : '',
    household: data.getAll('household'),
    commute: commute === '' ? null : commute,
    outdoorTimes: data.getAll('outdoorTimes'),
    focus: data.get('focus'),
    constraints: data.getAll('constraints'),
    purifier: data.get('purifier'),
    heating: data.get('heating'),
  });
  return {
    context,
    remember: data.get('remember') === 'on',
    errors: location.ok ? {} : { location: location.error },
  };
}

function hint(id: string, text: string): HTMLElement {
  return h('p', { class: 'hint', id }, text);
}

function choiceGroup(
  type: 'checkbox' | 'radio',
  name: string,
  legend: string,
  options: Record<string, string>,
  hintText?: string,
): HTMLFieldSetElement {
  const hintId = `${name}-hint`;
  return h(
    'fieldset',
    { class: 'field choice-group', 'aria-describedby': hintText ? hintId : undefined },
    h('legend', {}, legend),
    hintText ? hint(hintId, hintText) : null,
    h(
      'div',
      { class: 'choices' },
      Object.entries(options).map(([value, label]) =>
        h('label', { class: 'choice' }, h('input', { type, name, value }), h('span', {}, label)),
      ),
    ),
  );
}

function selectField(
  name: string,
  label: string,
  options: Record<string, string>,
  placeholder?: string,
): HTMLElement {
  const id = `ctx-${name}`;
  return h(
    'div',
    { class: 'field' },
    h('label', { for: id }, label),
    h(
      'select',
      { id, name },
      placeholder ? h('option', { value: '' }, placeholder) : null,
      Object.entries(options).map(([value, text]) => h('option', { value }, text)),
    ),
  );
}

/** Builds the optional fields. Location and the action buttons live in index.html. */
export function buildContextFields(): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(
    choiceGroup(
      'checkbox',
      'household',
      'Who is in your household?',
      HOUSEHOLD_LABELS,
      'Optional. Tick any that apply so we can add family-specific tips.',
    ),
    selectField('commute', 'How do you usually travel?', COMMUTE_LABELS, 'Prefer not to say'),
    choiceGroup(
      'checkbox',
      'outdoorTimes',
      'When are you usually outdoors or travelling?',
      TIME_WINDOW_LABELS,
    ),
    choiceGroup('radio', 'focus', 'What guidance do you want?', FOCUS_LABELS),
    selectField('purifier', 'Air purifier at home', PURIFIER_LABELS),
    selectField('heating', 'Main heating at home', HEATING_LABELS),
    choiceGroup(
      'checkbox',
      'constraints',
      'Anything we should work around?',
      CONSTRAINT_LABELS,
      'We’ll suggest options that fit, never ones you can’t use.',
    ),
  );
  return fragment;
}

export function fillContextForm(form: HTMLFormElement, context: UserContext): void {
  const set = (name: string, values: readonly string[]) => {
    for (const input of form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)) {
      input.checked = values.includes(input.value);
    }
  };
  const field = (name: string) =>
    form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;

  const location = field('location');
  if (location) location.value = context.location;
  const commute = field('commute');
  if (commute) commute.value = context.commute ?? '';
  const purifier = field('purifier');
  if (purifier) purifier.value = context.purifier;
  const heating = field('heating');
  if (heating) heating.value = context.heating;
  set('household', context.household);
  set('outdoorTimes', context.outdoorTimes);
  set('constraints', context.constraints);
  set('focus', [context.focus]);
}
