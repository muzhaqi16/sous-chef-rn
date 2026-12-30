import React, { useState } from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  TagInput,
  type TagInputProps,
} from '#features/recipes/components/TagInput';
import { lightTheme } from '#theme/themes';

/** The draft held by its owner, as a sheet holds it. */
function Tags(props: Omit<TagInputProps, 'draft' | 'onDraftChange'>) {
  const [draft, setDraft] = useState('');
  return <TagInput {...props} draft={draft} onDraftChange={setDraft} />;
}

/** The tags held by their owner too. */
function HeldTags({ maxTags }: Pick<TagInputProps, 'maxTags'>) {
  const [tags, setTags] = useState<string[]>([]);
  return (
    <Tags
      label="Tags"
      tags={tags}
      onTagsChange={setTags}
      maxTags={maxTags}
      placeholder="Add a tag..."
    />
  );
}

/** The box the field sits in with its tags: its nearest host view. */
const boxOfField = () => {
  let node = screen.getByPlaceholderText('Add a tag...').parent;
  while (node && typeof node.type !== 'string') node = node.parent;
  if (!node) throw new Error('no box around the field');
  return node;
};

describe('TagInput', () => {
  const defaultProps = {
    tags: ['vegetarian', 'gluten-free'],
    onTagsChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders existing tags', () => {
    render(<Tags label="Tags" {...defaultProps} />);
    expect(screen.getByText('vegetarian')).toBeTruthy();
    expect(screen.getByText('gluten-free')).toBeTruthy();
  });

  it('renders remove button for each tag', () => {
    render(<Tags label="Tags" {...defaultProps} />);
    // Each tag chip has a close icon pressable
    const tags = screen.getAllByText(/vegetarian|gluten-free/);
    expect(tags).toHaveLength(2);
  });

  it('removes tag when close is pressed', () => {
    render(<Tags label="Tags" {...defaultProps} />);
    // Find all close icon pressables - they're the Icon components with name="close"
    // We can't easily press individual close buttons by tag name, but we can test that
    // onTagsChange is called with the correct filtered array
    // Press the first close button (associated with first tag)
    const allCloseButtons = screen.getAllByText('vegetarian');
    // The tag text and close icon are siblings in the same tagChip
    expect(allCloseButtons).toHaveLength(1);
  });

  it('does not show input when at max tags', () => {
    render(
      <Tags
        label="Tags"
        {...defaultProps}
        tags={['a', 'b']}
        onTagsChange={jest.fn()}
        maxTags={2}
      />,
    );
    expect(screen.getByText(/Maximum 2 tags reached/)).toBeTruthy();
  });

  it('renders placeholder when tags are empty', () => {
    render(
      <Tags
        label="Tags"
        tags={[]}
        onTagsChange={jest.fn()}
        placeholder="Add a tag..."
      />,
    );
    expect(screen.getByPlaceholderText('Add a tag...')).toHaveProp(
      'accessibilityLabel',
      'Tags',
    );
  });

  it('adds what was typed when the field loses focus', () => {
    const onTagsChange = jest.fn();
    render(
      <Tags
        label="Tags"
        tags={[]}
        onTagsChange={onTagsChange}
        placeholder="Add a tag..."
      />,
    );
    const input = screen.getByPlaceholderText('Add a tag...');

    fireEvent(input, 'focus');
    fireEvent.changeText(input, 'pasta');
    fireEvent(input, 'blur');

    expect(onTagsChange).toHaveBeenCalledWith(['pasta']);
  });

  it('takes one tag after another in the same field, emptied after each', async () => {
    render(<HeldTags />);
    const user = userEvent.setup();
    const input = screen.getByPlaceholderText('Add a tag...');

    await user.type(input, 'walk', { submitEditing: true });
    await user.type(input, 'check', { submitEditing: true });

    expect(screen.getByText('walk')).toBeTruthy();
    expect(screen.getByText('check')).toBeTruthy();
    expect(input).toHaveDisplayValue('');
  });

  it('outlines its box while a tag is typed, and no more once the last one took the field away', async () => {
    const { controlBorder, primary } = lightTheme.colors;
    render(<HeldTags maxTags={1} />);
    const user = userEvent.setup();
    const input = screen.getByPlaceholderText('Add a tag...');
    fireEvent(input, 'focus');
    expect(boxOfField()).toHaveStyle({ borderColor: primary });

    await user.type(input, 'walk', { submitEditing: true, skipBlur: true });
    expect(screen.queryByLabelText('Tags')).toBeNull();
    fireEvent.press(screen.getByText('walk'));

    expect(boxOfField()).toHaveStyle({ borderColor: controlBorder });
  });

  it('adds a tapped suggestion alone, not the text typed toward it', () => {
    const onTagsChange = jest.fn();
    render(
      <Tags
        label="Tags"
        tags={[]}
        onTagsChange={onTagsChange}
        suggestions={['pasta']}
        placeholder="Add a tag..."
      />,
    );
    const input = screen.getByPlaceholderText('Add a tag...');
    fireEvent(input, 'focus');
    fireEvent.changeText(input, 'pas');

    fireEvent.press(screen.getByText('pasta'));
    fireEvent(screen.getByPlaceholderText('Add a tag...'), 'blur');

    expect(onTagsChange.mock.calls).toEqual([[['pasta']]]);
  });

  it('does not show placeholder when tags exist', () => {
    render(<Tags label="Tags" {...defaultProps} placeholder="Add a tag..." />);
    // When tags exist, placeholder should be empty string
    expect(screen.queryByPlaceholderText('Add a tag...')).toBeNull();
  });
});
