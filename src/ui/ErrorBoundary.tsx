// Last line of defence for render crashes: a recoverable screen instead of a
// blank or red one. Logs only the error name, never data or stack contents.
import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from '../theme';
import { ErrorState } from './components';
import { t } from '../i18n';

type State = { failed: boolean };

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('render error', error instanceof Error ? error.name : typeof error);
  }

  render() {
    return this.state.failed ? <Fallback onReset={() => this.setState({ failed: false })} /> : this.props.children;
  }
}

function Fallback({ onReset }: { onReset: () => void }) {
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ErrorState
        title={t('Something went wrong')}
        message={t('This screen hit a problem. Your saved data and anything waiting to sync are safe on this phone.')}
        onRetry={onReset}
      />
    </SafeAreaView>
  );
}
