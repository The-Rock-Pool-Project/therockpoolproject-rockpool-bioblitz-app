import { Component, OnInit } from '@angular/core';
import { InatAuthService } from 'src/app/services/inat-auth/inat-auth.service';

@Component({
  selector: 'app-landing',
  templateUrl: './landing.page.html',
  styleUrls: ['./landing.page.scss']
})
export class LandingPage implements OnInit {

  constructor(
      private inatAuthService: InatAuthService
    ) { }
  
    ngOnInit() {
    }
  
    public async authenticateInat() {
      this.inatAuthService.requestAccess();
    }

}
