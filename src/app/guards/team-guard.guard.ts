import { CanActivateFn, Router } from '@angular/router';
import { TeamService } from '../services/team/team.service';
import { inject } from '@angular/core';
import { first, lastValueFrom, map, skip, skipWhile, take } from 'rxjs';
import { EventService } from '../services/event/event.service';
import { AuthService } from '../services/auth/auth.service';

export const teamGuard: CanActivateFn = async (route, state) => {
    const teamService = inject(TeamService);
    const router = inject(Router);
    const authService = inject(AuthService);
    const eventService = inject(EventService);
    const slug = route.paramMap.get('event');
    if (!slug) return false;
    return eventService.getCurrentEvent(slug).then((event) => {
      if (!event) {
        router.navigate(['/']);
        return false;
      }
      return teamService.loadUserTeam(authService.getCurrentUserUid(), slug).then((currentTeam) => {
        // only check if the team is loaded if it is the observations page
        if (route.url[0].path !== 'observations') return true;
        // if observations observe until the team is loaded then navigate
        return lastValueFrom(currentTeam.pipe(
          skipWhile((v) => v === undefined),
          first(),
          map((data) => {
           if (data) {
             return true;
           } else {
             router.navigate(['/event/'+ slug +'/event-info']);
             return false;
           }
          }) 
         ))
      }).catch((err) => {
        console.log(err);
        return false;
      })
    })
    
    
};
