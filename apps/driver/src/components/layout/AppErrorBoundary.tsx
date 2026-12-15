import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  dispatchExitTripUi,
  dispatchResetErrorBoundary,
  ROAM_RECONNECTED_EVENT,
  ROAM_RESET_ERROR_BOUNDARY_EVENT,
} from '../../utils/networkReconnect';
import { readPersistedActiveRideId } from '../../utils/driverActiveRideSession';
import { SomethingWentWrongScreen } from '../opening/OpeningStatusScreens';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  private onReconnected = () => {
    if (this.state.hasError) this.reset();
  };

  private onResetEvent = () => {
    if (this.state.hasError) this.reset();
  };

  componentDidMount() {
    window.addEventListener(ROAM_RECONNECTED_EVENT, this.onReconnected);
    window.addEventListener(ROAM_RESET_ERROR_BOUNDARY_EVENT, this.onResetEvent);
  }

  componentWillUnmount() {
    window.removeEventListener(ROAM_RECONNECTED_EVENT, this.onReconnected);
    window.removeEventListener(ROAM_RESET_ERROR_BOUNDARY_EVENT, this.onResetEvent);
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AppErrorBoundary]', error, info.componentStack);
  }

  reset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <SomethingWentWrongScreen
          hasActiveTrip={Boolean(readPersistedActiveRideId())}
          onTryAgain={() => {
            this.reset();
            dispatchResetErrorBoundary();
          }}
          onGoHome={() => {
            dispatchExitTripUi();
            this.reset();
          }}
        />
      );
    }
    return this.props.children;
  }
}
