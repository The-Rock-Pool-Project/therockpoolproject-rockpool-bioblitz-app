import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TeamModalPage } from './team-modal.page';

describe('TeamModalPage', () => {
  let component: TeamModalPage;
  let fixture: ComponentFixture<TeamModalPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(TeamModalPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
