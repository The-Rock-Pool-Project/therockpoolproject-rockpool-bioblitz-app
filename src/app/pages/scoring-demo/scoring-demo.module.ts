import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { ScoringDemoPage } from './scoring-demo.page';
import { ScoringDemoManualPage } from './scoring-demo-manual.page';
import { ScoringDemoPageRoutingModule } from './scoring-demo-routing.module';

@NgModule({
  declarations: [ScoringDemoPage, ScoringDemoManualPage],
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    ScoringDemoPageRoutingModule,
  ],
})
export class ScoringDemoPageModule {}
