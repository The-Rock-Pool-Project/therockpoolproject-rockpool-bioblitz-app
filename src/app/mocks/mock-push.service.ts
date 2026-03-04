import { Injectable } from '@angular/core';

@Injectable()
export class MockPushService {
  public init(): void {}
  public pushPermissions(): Promise<void> {
    return Promise.resolve();
  }
}
