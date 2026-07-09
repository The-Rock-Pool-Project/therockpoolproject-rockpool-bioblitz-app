import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  FormBuilder,
  FormGroup,
  Validators,
} from '@angular/forms';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { AuthService } from 'src/app/services/auth/auth.service';
import { UserService } from 'src/app/services/user/user.service';
import { MemberService } from 'src/app/services/member/member.service';
import { HubService } from 'src/app/services/hub/hub.service';
import { Hub } from 'src/app/models/member';

interface PrefillResult {
  firstName: string | null;
  lastName: string | null;
  postcode: string | null;
  hub: string | null;
}

const PREFILL_TIMEOUT_MS = 2000;

const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

@Component({
  selector: 'app-register',
  templateUrl: './register.page.html',
  styleUrls: ['./register.page.scss'],
  standalone: false,
})
export class RegisterPage implements OnInit {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private userService = inject(UserService);
  private memberService = inject(MemberService);
  private hubService = inject(HubService);
  private functions = inject(Functions);
  private router = inject(Router);

  form: FormGroup;
  hubs: Hub[] = [];
  loadingHubs = true;
  hubsError: string | null = null;
  submitting = false;
  submitError: string | null = null;
  prefilled = false;

  constructor() {
    this.form = this.fb.group({
      firstName: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(50)]],
      lastName: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(50)]],
      postcode: ['', [Validators.required, Validators.pattern(UK_POSTCODE)]],
      hub: ['', Validators.required],
      tncsAccepted: [false, Validators.requiredTrue],
    });
  }

  async ngOnInit() {
    try {
      this.hubs = await this.hubService.getHubs();
    } catch (err: unknown) {
      this.hubsError = err instanceof Error ? err.message : String(err);
    } finally {
      this.loadingHubs = false;
    }

    await this.tryPrefillFromMailerLite();
  }

  private async tryPrefillFromMailerLite() {
    try {
      const lookup = httpsCallable<unknown, PrefillResult | null>(
        this.functions,
        'lookupSubscriberByEmail',
      );
      const timeout = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), PREFILL_TIMEOUT_MS),
      );
      const result = await Promise.race([
        lookup({}).then((r) => r.data),
        timeout,
      ]);
      if (result) this.applyPrefill(result);
    } catch {
      // Silent fallback — registration must not be blocked by lookup errors.
    }
  }

  private applyPrefill(p: PrefillResult) {
    const patch: Record<string, string> = {};
    if (p.firstName) patch['firstName'] = p.firstName;
    if (p.lastName) patch['lastName'] = p.lastName;
    if (p.postcode) patch['postcode'] = p.postcode;
    if (p.hub) {
      const target = p.hub.toLowerCase();
      const match = this.hubs.find((h) => h.name.toLowerCase() === target);
      if (match) patch['hub'] = match.id;
    }
    if (Object.keys(patch).length > 0) {
      this.form.patchValue(patch);
      this.prefilled = true;
    }
  }

  async submit() {
    if (this.form.invalid || this.submitting) return;
    this.submitting = true;
    this.submitError = null;

    try {
      const uid = this.authService.getCurrentUserUid();
      if (!uid) throw new Error('You must be signed in to register.');

      // userData was populated by the OAuth success page; ensure it's loaded
      // AND matches the current auth uid. A stale cache from a previous
      // account would otherwise be written into the members doc.
      if (!this.userService.userData || this.userService.userId !== uid) {
        await this.userService.getDetails(uid);
      }
      const userData = this.userService.userData;
      if (!userData?.email || !userData?.inat_user_id) {
        throw new Error('Missing iNaturalist profile details. Please sign in again.');
      }

      const raw = this.form.value;
      await this.memberService.createMemberRecord(uid, {
        firstName: raw.firstName.trim(),
        lastName: raw.lastName.trim(),
        email: userData.email,
        postcode: raw.postcode.trim().toUpperCase(),
        hub: raw.hub,
        inatUserId: userData.inat_user_id,
      });

      this.router.navigate(['/event-list']);
    } catch (err: unknown) {
      this.submitError = err instanceof Error ? err.message : 'Registration failed.';
    } finally {
      this.submitting = false;
    }
  }

  fieldInvalid(name: string): boolean {
    const ctrl = this.form.controls[name];
    return !!ctrl && ctrl.touched && ctrl.invalid;
  }
}
