import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { TvLogin } from '../pair/TvLogin';
import { firstUrlIn, setLinkDraft, setSourceDraft } from '../../nav/drafts';

/** The first screen of a new install: one box for a link, and the things that are not a link. */
export const WelcomeView: React.FC = () => {
  const { setSection } = useApp();
  const [link, setLink] = useState('');
  const [phone, setPhone] = useState(false);
  const tv = document.documentElement.dataset.tv === 'true';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setLinkDraft(firstUrlIn(link));
    setSection('add');
  };

  const choices = [
    { title: 'Sign in to a provider', go: () => { setSourceDraft('xtream'); setSection('sources'); } },
    { title: 'Open a playlist file', go: () => { setSourceDraft('m3u'); setSection('sources'); } },
    { title: 'Set up a camera', go: () => setSection('camera-setup') },
    { title: 'Edit videos and photos on this device', go: () => setSection('gallery') },
  ];

  return (
    <div className="mx-auto w-full max-w-xl px-5 py-10 sm:py-20">
      <h1 className="text-3xl font-bold tracking-tight text-label sm:text-4xl">What do you want to watch?</h1>

      {tv && (
        <button type="button" onClick={() => setPhone(true)} className="mt-6 min-h-[52px] w-full rounded-lg bg-label px-6 text-sm font-semibold text-canvas hover:opacity-85">
          Log in with phone
        </button>
      )}
      {phone && <TvLogin onClose={() => setPhone(false)} />}

      <form onSubmit={submit} className="mt-6 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="welcome-link" className="sr-only">Your link</label>
        <input
          id="welcome-link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Playlist, provider or stream address"
          autoComplete="off"
          spellCheck={false}
          className="min-h-[52px] w-full rounded-lg border border-white/15 bg-surface px-4 text-base text-label placeholder:text-label-3 focus:border-accent-text"
        />
        <button type="submit" disabled={!link.trim()} className="min-h-[52px] shrink-0 rounded-lg bg-label px-6 text-sm font-semibold text-canvas hover:opacity-85 disabled:opacity-50">
          Continue
        </button>
      </form>

      <ul className="mt-10 divide-y divide-white/[0.08] border-y border-white/[0.08]">
        {choices.map(({ title, go }) => (
          <li key={title}>
            <button type="button" data-nav-focusable="true" onClick={go} className="flex min-h-[52px] w-full items-center gap-4 px-1 py-3 text-left hover:bg-white/[0.03]">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-label">{title}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
