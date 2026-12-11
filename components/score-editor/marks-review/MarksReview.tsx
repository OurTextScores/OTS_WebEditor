'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useSearchParams } from 'next/navigation';
import React, { useEffect, useSyncExternalStore } from 'react';
import { defaultCommandRegistry } from '../../../lib/commands/registry';
import { describeMark } from '../../performer/annotations/annotationHistory';
import { Button } from '../../ui/Button';
import { Dialog, DialogContent } from '../../ui/Dialog';
import type { EditorCore } from '../core';
import { isMarksReviewOpen, setMarksReviewOpen, subscribeToMarksReview } from './marksReviewStore';
import { marksReaderFor } from './readMarks';
import type { ReviewDecision } from './reviewItems';
import { useMarksReview } from './useMarksReview';

const CHOICES: { value: ReviewDecision; label: string }[] = [
  { value: 'engrave', label: 'Engrave' },
  { value: 'keep', label: 'Keep as mark' },
  { value: 'delete', label: 'Delete' },
];

const partName = (part: number) => (part < 0 ? 'Full score' : `Part ${part + 1}`);

/**
 * Rehearsal marks to review (performer mode, Phase 7a): the marks made in performer mode on this device for the score
 * open here. Stamps engrave by rule (Engrave, the default where a rule applies); anything can be kept as a mark or
 * deleted. Engraving is one edit (Undo engraving puts everything back). A notice offers the review when marks wait.
 */
export function MarksReview({
  core,
  editable = true,
  ai,
}: {
  core: Pick<EditorCore, 'score' | 'performMutation' | 'runSerializedScoreOperation'>;
  /**
   * The editor takes edits (the score is open and interactive). Until then an engraving would be skipped (the editor
   * refuses the mutation) and reported as "Engraved 0.", so Engrave waits.
   */
  editable?: boolean;
  /** The editor's AI settings: with a model and key, handwriting can be read (Phase 7c-2). */
  ai?: {
    aiEnabled: boolean;
    aiProvider: string;
    aiApiKey: string;
    aiModel: string;
    requestAiText: Parameters<typeof marksReaderFor>[0]['request'];
  };
}) {
  const reader = ai
    ? marksReaderFor({
        enabled: ai.aiEnabled,
        provider: ai.aiProvider,
        apiKey: ai.aiApiKey,
        model: ai.aiModel,
        request: ai.requestAiText,
      })
    : null;
  const params = useSearchParams();
  const scoreKey = params.get('score');
  const askedToReview = params.get('review') === '1';
  const open = useSyncExternalStore(subscribeToMarksReview, isMarksReviewOpen, () => false);
  const review = useMarksReview(core, scoreKey, reader);
  const { items, decisions, outcome } = review;
  const toEngrave = items.filter((item) => decisions.get(item.annotation.id) === 'engrave').length;
  const toDelete = items.filter((item) => decisions.get(item.annotation.id) === 'delete').length;
  // Opened from performer mode's "Review N marks in editor": the review opens once the marks are in
  const hasItems = items.length > 0;
  useEffect(() => {
    if (askedToReview && hasItems) setMarksReviewOpen(true);
  }, [askedToReview, hasItems]);

  return (
    <>
      {items.length > 0 && !open && (
        <Button
          type="button"
          size="sm"
          data-testid="marks-review-notice"
          className="fixed bottom-12 left-4 z-30 shadow-md"
          onClick={() => setMarksReviewOpen(true)}
        >
          {items.length} rehearsal mark{items.length === 1 ? '' : 's'} to review
        </Button>
      )}
      <Dialog open={open} onOpenChange={setMarksReviewOpen}>
        <DialogContent className="max-w-2xl" data-testid="marks-review">
          <DialogPrimitive.Title className="text-lg font-semibold text-slate-900">
            Rehearsal marks
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1 text-sm text-slate-600">
            Marks made in performer mode on this device. Engraved marks become notation, and
            performer mode then shows the notation instead of the mark.
          </DialogPrimitive.Description>
          <ul className="mt-3 max-h-96 space-y-2 overflow-y-auto" data-testid="marks-review-items">
            {items.map(({ annotation, proposal }) => (
              <li
                key={annotation.id}
                data-testid="marks-review-item"
                className="flex items-center gap-3 rounded border border-slate-200 p-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-800">
                    {describeMark(annotation)} · {partName(annotation.scorePart)}
                  </span>
                  <span className="block text-xs text-slate-500">{proposal.label}</span>
                </span>
                <span
                  role="radiogroup"
                  aria-label={`Decision for ${describeMark(annotation)}`}
                  className="flex gap-1"
                >
                  {CHOICES.map((choice) => (
                    <Button
                      key={choice.value}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={decisions.get(annotation.id) === choice.value}
                      variant={
                        decisions.get(annotation.id) === choice.value ? 'primary' : 'outline'
                      }
                      disabled={choice.value === 'engrave' && !proposal.engrave}
                      onClick={() => review.decide(annotation.id, choice.value)}
                    >
                      {choice.label}
                    </Button>
                  ))}
                </span>
              </li>
            ))}
            {!items.length && <li className="text-sm text-slate-500">No marks waiting.</li>}
          </ul>
          {review.unread.length > 0 && (
            <div
              data-testid="marks-review-ai"
              className="mt-3 flex items-center gap-3 rounded border border-slate-200 p-2 text-xs text-slate-600"
            >
              {reader ? (
                <>
                  <span className="flex-1">
                    {review.reading
                      ? `Reading ${review.reading.done + 1} of ${review.reading.total}…`
                      : `Sends ${review.unread.length === 1 ? 'that mark' : 'those marks'} and the bars ${review.unread.length === 1 ? 'it is' : 'they are'} in to ${reader.label}, with your key. You still choose what to engrave.`}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    data-testid="marks-review-read-ai"
                    disabled={Boolean(review.reading)}
                    onClick={() => void review.readWithAi()}
                  >
                    Read {review.unread.length} with AI
                  </Button>
                </>
              ) : (
                <span data-testid="marks-review-ai-setup">
                  {review.unread.length} handwritten mark{review.unread.length === 1 ? '' : 's'}{' '}
                  could be read by AI: choose a model and enter your key in the AI panel.
                </span>
              )}
            </div>
          )}
          {outcome && (
            <div
              role="status"
              data-testid="marks-review-outcome"
              className="mt-3 space-y-1 text-sm text-slate-700"
            >
              <p>
                Engraved {outcome.engraved.length}
                {outcome.deleted.length ? `, deleted ${outcome.deleted.length}` : ''}.
              </p>
              {outcome.declined.map(({ annotation, reason }) => (
                <p key={annotation.id} className="text-xs text-amber-700">
                  {describeMark(annotation)}: {reason} (kept as a mark)
                </p>
              ))}
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            {outcome && (
              <Button
                type="button"
                size="sm"
                data-testid="marks-review-undo"
                onClick={() => void review.undo(() => defaultCommandRegistry.run('edit.undo'))}
              >
                Undo engraving
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="marks-review-engrave"
              disabled={review.busy || !hasItems || (toEngrave > 0 && !editable)}
              title={toEngrave > 0 && !editable ? 'The score is still opening' : undefined}
              onClick={() => void review.engrave()}
            >
              {toEngrave ? `Engrave ${toEngrave}` : toDelete ? 'Apply' : 'Done reviewing'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
