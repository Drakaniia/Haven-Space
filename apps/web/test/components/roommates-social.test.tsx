import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  InterestsSection,
  ProfileCompletionCard,
  type FormState,
} from '../../src/features/roommates/components/RoommateProfileParts';

afterEach(() => cleanup());

function baseForm(overrides: Partial<FormState> = {}): FormState {
  return {
    display_name: 'Alex',
    birth_date: '2001-01-01',
    gender: 'male',
    occupation_type: 'student',
    school_or_workplace: 'UP',
    show_photo: true,
    preferred_city: 'Quezon City',
    budget_min: '4000',
    budget_max: '7000',
    preferred_roommate_gender: 'any',
    move_in_date: '2026-08-01',
    preferred_room_type: 'shared',
    max_roommates: '1',
    sleep_schedule: 'flexible',
    cleanliness: 'moderate',
    smoking: 'non_smoker',
    smoking_strict: false,
    environment: 'moderate',
    social: 'balanced',
    other_habits: '',
    about_me: 'Quiet student who likes coffee.',
    is_discoverable: true,
    availability_status: 'looking_for_roommate',
    show_age: true,
    show_gender: true,
    drinking: 'never',
    visitors: 'rarely',
    pets: null,
    cooking: null,
    interests: ['Gaming'],
    preferred_sleep_schedule: 'flexible',
    preferred_cleanliness: null,
    preferred_environment: null,
    ...overrides,
  };
}

test('ProfileCompletionCard reports 100% when all suggested sections are filled', () => {
  render(<ProfileCompletionCard form={baseForm()} hasPhoto />);
  expect(screen.getByText('Profile Completion: 100%')).toBeDefined();
  expect(screen.getByText('All set')).toBeDefined();
});

test('ProfileCompletionCard lists missing sections when profile is incomplete', () => {
  render(
    <ProfileCompletionCard
      form={baseForm({ about_me: '', interests: [], drinking: null, visitors: null })}
      hasPhoto={false}
    />
  );
  expect(screen.getByText('Profile Completion: 40%')).toBeDefined();
  expect(
    screen.getByText(/Profile picture, About me, Lifestyle details, Interests/)
  ).toBeDefined();
});

test('InterestsSection adds a custom interest and skips case-insensitive duplicates', () => {
  const onChange = vi.fn();
  render(<InterestsSection interests={['Gaming']} onChange={onChange} error={null} />);

  const input = screen.getByLabelText('Add custom interest');
  fireEvent.change(input, { target: { value: '  gaming  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(onChange).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: 'Board games' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(onChange).toHaveBeenCalledWith(['Gaming', 'Board games']);
});
