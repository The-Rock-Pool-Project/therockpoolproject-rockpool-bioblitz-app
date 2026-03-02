import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DiscoveryFlowPage } from './discovery-flow.page';

describe('DiscoveryFlowPage', () => {
  let component: DiscoveryFlowPage;
  let fixture: ComponentFixture<DiscoveryFlowPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(DiscoveryFlowPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
