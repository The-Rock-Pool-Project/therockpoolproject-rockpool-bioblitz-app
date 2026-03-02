import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaxonPage } from './taxon.page';

describe('TaxonPage', () => {
  let component: TaxonPage;
  let fixture: ComponentFixture<TaxonPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(TaxonPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
