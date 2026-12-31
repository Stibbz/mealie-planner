import { Component, type ReactNode } from 'react';
import { Btn } from './fx';

/** A mistake in the app shows this instead of a white screen. What was saved on the device stays. */
export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="onb">
        <div className="onb-card" role="alert">
          <h1 className="onb-h">Er ging iets mis</h1>
          <p className="meta">Dit ligt aan de app, niet aan jou. Wat je hebt opgeslagen is er nog.</p>
          <Btn variant="primary" full onClick={() => location.reload()}>Opnieuw laden</Btn>
          <Btn variant="ghost" full onClick={() => location.assign('/')}>Naar het beginscherm</Btn>
        </div>
      </div>
    );
  }
}
