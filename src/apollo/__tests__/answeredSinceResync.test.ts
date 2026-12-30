import {
  forgetAnswersSinceResync,
  noteAsked,
  startAnswersSinceResync,
  wasAnsweredSinceResync,
  wasAnsweredWholeSinceResync,
} from '../answeredSinceResync';

/** A query asked now and answered at once. */
const answers = (
  operationName: string,
  variables: Record<string, string>,
  answer?: { erred: boolean },
) => noteAsked(operationName, variables)(answer);

/**
 * Every search term and page is its own key, so a long session after one
 * resync must not keep every answer it ever had.
 */
describe('answeredSinceResync', () => {
  beforeEach(() => startAnswersSinceResync());

  it('holds a bounded number of answers, dropping the stalest first', () => {
    answers('Pantry', { id: 'p1' });
    for (let term = 0; term < 2_000; term++) {
      answers('Search', { term: String(term) });
      // Answered again, so it is never the stalest.
      if (term % 100 === 0) answers('Pantry', { id: 'p1' });
    }

    expect(wasAnsweredSinceResync('Search', { term: '0' })).toBe(false);
    expect(wasAnsweredSinceResync('Search', { term: '1999' })).toBe(true);
    expect(wasAnsweredSinceResync('Pantry', { id: 'p1' })).toBe(true);
  });

  it('keeps a query answered whole as answered when a later answer errs', () => {
    answers('Pantry', { id: 'p1' });
    answers('Pantry', { id: 'p1' }, { erred: true });

    expect(wasAnsweredSinceResync('Pantry', { id: 'p1' })).toBe(true);
  });

  it('counts an answer whole as the end of a run of errors', () => {
    answers('Pantry', { id: 'p1' }, { erred: true });
    answers('Pantry', { id: 'p1' });

    expect(wasAnsweredSinceResync('Pantry', { id: 'p1' })).toBe(true);
  });

  // A query that keeps erring stops being re-asked, but what it holds is not
  // the server's answer.
  it('counts no answer with errors as whole, however many', () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      answers('Pantry', { id: 'p1' }, { erred: true });
    }

    expect(wasAnsweredSinceResync('Pantry', { id: 'p1' })).toBe(true);
    expect(wasAnsweredWholeSinceResync('Pantry', { id: 'p1' })).toBe(false);
    answers('Pantry', { id: 'p1' });
    expect(wasAnsweredWholeSinceResync('Pantry', { id: 'p1' })).toBe(true);
  });

  // The keys carry search terms and ids; the catch-up a resync started goes on.
  it("forgets every answer at a session end, and notes the next session's", () => {
    answers('Search', { term: 'gluten free' });
    const inFlight = noteAsked('Search', { term: 'nut free' });

    forgetAnswersSinceResync();
    inFlight();

    expect(wasAnsweredSinceResync('Search', { term: 'gluten free' })).toBe(
      false,
    );
    expect(wasAnsweredSinceResync('Search', { term: 'nut free' })).toBe(false);
    answers('Pantry', { id: 'p2' });
    expect(wasAnsweredSinceResync('Pantry', { id: 'p2' })).toBe(true);
  });

  it('leaves out an answer to what was asked before the resync', () => {
    const inFlight = noteAsked('Pantry', { id: 'p1' });

    startAnswersSinceResync();
    inFlight();

    expect(wasAnsweredSinceResync('Pantry', { id: 'p1' })).toBe(false);
  });
});
