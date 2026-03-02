import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ThrottleClickDirective } from './throttle-click.directive';

@NgModule({
    imports: [
      CommonModule
    ],
    declarations: [ThrottleClickDirective],
    exports: [ThrottleClickDirective]
  })
  export class ThrottleDirectiveModule {}
