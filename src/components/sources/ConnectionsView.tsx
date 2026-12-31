import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Button } from '../ui/primitives';
import { WelcomeView } from '../welcome/WelcomeView';
import { SourceManagerView } from './SourceManagerView';

export const ConnectionsView: React.FC = () => {
  const { sources } = useApp();
  const [adding, setAdding] = useState(false);
  if (!sources.length) return <WelcomeView />;
  return (
    <>
      <div className="flex justify-end px-3 pt-3">
        <Button variant={adding ? 'quiet' : 'primary'} onClick={() => setAdding(!adding)}>{adding ? 'Back to connections' : 'Add connection'}</Button>
      </div>
      {adding ? <WelcomeView /> : <SourceManagerView />}
    </>
  );
};
