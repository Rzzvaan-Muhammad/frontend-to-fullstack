'use client';
import { useEffect, useRef, useState } from 'react';
import { lessonState, touch, update, useProgress } from '../lib/progress';

export default function FillTable({ lessonId, introHtml, answerHtml }: { lessonId: string; introHtml: string; answerHtml: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = useProgress();
  const blanks = lessonState(p, lessonId).blanks ?? [];
  const [show, setShow] = useState(false);
  useEffect(() => {
    const inputs = Array.from(ref.current?.querySelectorAll<HTMLInputElement>('input.blank') ?? []);
    inputs.forEach((el, i) => {
      if (document.activeElement !== el) el.value = blanks[i] ?? '';
      el.oninput = () => update((q) => { const l = touch(q, lessonId); const b = [...(l.blanks ?? [])]; b[i] = el.value; l.blanks = b; });
    });
  }, [blanks, lessonId]);
  return (
    <div className="mt-4 max-w-3xl">
      <h1 className="a-rise font-display font-semibold text-[22px] leading-snug">Fill in the table first. It makes the written answers easier.</h1>
      <div ref={ref} className="a-rise d1 prose mt-3" dangerouslySetInnerHTML={{ __html: introHtml }} />
      {answerHtml && (
        <div className="mt-4">
          <button className="btn btn-ghost" onClick={() => setShow(!show)}>{show ? 'Hide the filled table' : 'Compare with the filled table'}</button>
          {show && <div className="a-rise prose mt-4 rounded-2xl bg-surface p-4" dangerouslySetInnerHTML={{ __html: answerHtml }} />}
        </div>
      )}
    </div>
  );
}
