import { Component, ViewChild, ElementRef } from '@angular/core';
import { AlertController, IonContent, ModalController } from '@ionic/angular';
import { Camera, CameraResultType } from '@capacitor/camera';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { AuthService } from 'src/app/services/auth/auth.service';
import { AnimalMatch } from 'src/app/models/animal-match.model';
import { CATEGORIES, TAXON_IDS } from 'src/app/constants/taxa.constants';
import { calculateScore } from 'src/app/utils/scoring.utils';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';

import * as ExifReader from 'exifreader';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { Observation } from 'src/app/models/inat';
import { WebflowEvent } from 'src/app/models/event';
import { environment } from 'src/environments/environment';
import { OfflineQueueService } from 'src/app/services/offline-queue/offline-queue.service';
@Component({
  selector: 'app-discovery-flow',
  templateUrl: './discovery-flow.page.html',
  styleUrls: ['./discovery-flow.page.scss'],
})
export class DiscoveryFlowPage {
  step = 1;
  selectedCategory: { name: string, taxonIds: number[] } | null = null;
  selectedMatch: AnimalMatch | null = null;
  selectedImage: Blob | null = null;
  selectedUri: string | undefined;
  selectedImageExif: any;
  observation: Observation | null = null;
  event: WebflowEvent | null = null;

  lat: number | undefined;
  lng: number | undefined;
  isLoading = false;
  isScanning = false;
  isSearching = false
  livePhotoTime: Date | null = null;

  animalMatches: AnimalMatch[] = [];
  searchMatches: AnimalMatch[] = [];
  searchQuery = '';

  categories = [...CATEGORIES, { name: 'Other', taxonIds: [], img: 'taxonomy-other.svg' }];
  protected calculateScore = calculateScore;

  visionError: string | null = null;

  @ViewChild('fileInput', { static: false }) fileInput!: ElementRef;
  @ViewChild('content') contentElem!: IonContent;

  loadingMessages = [
    "Kelp is on the way! Fetching those creature details now.",
    "Don’t get crabby, we’re almost there!",
    "Just waiting on the net-to-work…Hold your seahorses!",
    "We’re just filtering through the results."
  ]
  loadingMessageIndex = 0
  loadingMessageText = this.loadingMessages[0]
  loadingMessageInterval: any = null
  showLoadingMessages = false
  speciesStatus: string | null = null

  constructor(
    private ukScoreService: UkScoreService,
    private modalCtrl: ModalController,
    private inatDataService: InatDataService,
    private authService: AuthService,
    private eventService: EventService,
    private alertController: AlertController,
    private teamService: TeamService,
    private offlineQueueService: OfflineQueueService
  ) {
    this.eventService.getCurrentEvent().then((event) => {
      if (event) this.event = event;
    });
  }

  startLoadingMessages() {
    this.showLoadingMessages = false;
    this.loadingMessageIndex = 0;
    this.loadingMessageText = this.loadingMessages[0];
    this.clearLoadingMessages();      
    this.loadingMessageInterval = setInterval(() => {
      this.showLoadingMessages = true;
      this.loadingMessageIndex = (this.loadingMessageIndex + 1) % this.loadingMessages.length;
      this.loadingMessageText = this.loadingMessages[this.loadingMessageIndex];
    }, 5000);
  }

  clearLoadingMessages() {
    if (this.loadingMessageInterval) {
      clearInterval(this.loadingMessageInterval);
      this.loadingMessageInterval = null;
    }
    this.showLoadingMessages = false;
  }

  selectCategory(category: { name: string; taxonIds: number[] }) {
    this.selectedCategory = category;
  }

  getUkCount(taxonId: number): number {
    return this.ukScoreService.getUkCount(taxonId) ?? 0;
  }

  selectMatch(match: AnimalMatch) {
    this.selectedMatch = match;
  }

  async nextStep() {
    if (this.step === 1 && !this.selectedCategory) return;
    this.step++;
  }

  async handleImageSelection(source: 'gallery' | 'camera') {
    try {
      navigator.geolocation.getCurrentPosition((res) => {
        this.lat = res.coords.latitude;
        this.lng = res.coords.longitude;
      });
      let images;
      let selected;
      let original;
      if (source == 'gallery') {
        images = await Camera.pickImages({ quality: 90, limit: 1 }).catch((err) => console.log('pick photo error', err));
        if (!images) return;
        if (images?.photos.length > 1) {
          const alert = await this.alertController.create({
            header: 'Too many images',
            message: 'You have selected ' + images.photos.length + ' images.  Please only choose one.',
            buttons: ['Ok']
          });
          alert.present();
          return;
        }
        original = images.photos[0].webPath;
        selected = await this.compressImage(images?.photos[0]?.webPath, 10)
    } else {
        images = await Camera.getPhoto({ resultType: CameraResultType.Uri, quality: 90, saveToGallery: true });
        this.livePhotoTime = new Date();
        if (images.webPath) {
          original = images.webPath;
          selected = await this.compressImage(images?.webPath, 10);
        }
      }

      const isValidDate = original ? await this.validateImageDate(original) : false;

      if (!isValidDate) {
        const alert = await this.alertController.create({
          header: 'Invalid date',
          message: 'Cannot upload. This photo was taken outside the event\'s date range.',
          buttons: ['Ok']
        });
        alert.present();
        this.step = 2;
        return;
      }

      if (selected) {
        this.selectedImage = selected;
        this.selectedUri = original;
        this.step = 3;
        await this.processImage();
      }
    } catch (err) {
      console.error('Image selection failed:', err);
    }
  }

  async validateImageDate(imageUri: string): Promise<boolean> {
    try {;
      const file = await fetch(imageUri).then((res) => res.blob());
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.readAsArrayBuffer(file);
        fr.onloadend = async function () {
          const exifData = await ExifReader.load(this.result as ArrayBuffer);
          resolve(exifData);
        };
      }).then((exif: any) => {
        console.log(exif);
        let imageDate = new Date();
        let isValid = false;
        if (!this.event) {
          console.warn('No event date range found, allowing upload.');
          return true;
        }
        const start = this.eventService.startTime;
        const end = this.eventService.endTime;
        const obsEnd = this.eventService.obsEndTime;
        const exifDate =
          exif['DateTimeOriginal'] ||
          exif['DateTimeDigitized'] ||
          exif['DateTime'];
        if (!start || !end || !obsEnd) return true;
        if (!exifDate) {
          console.warn('No EXIF date found, is it uploaded in the observation timeframe?');
          isValid = imageDate >= start && imageDate <= obsEnd;
        } else {
          imageDate = this.parseDate(exifDate.value[0]);
          console.log('taken at', imageDate);
          isValid = imageDate >= start && imageDate <= end;
        }
        this.selectedImageExif = exif;
        if (!isValid) {
          console.warn('Image date is outside event range:', imageDate);
        }
        return !environment.testPhoto ? true : isValid;
      })
    } catch (err) {
      console.error('EXIF validation error:', err);
      return true; // allow fallback
    }
  }

  async getCurrentLocation(): Promise<void> {
    if (this.selectedImageExif && this.selectedImageExif['GPSLatitude'] && this.selectedImageExif['GPSLongitude']) {
      const latVal = this.selectedImageExif['GPSLatitude'].description;
      const lngVal = this.selectedImageExif['GPSLongitude'].description;
      const isNorth = this.selectedImageExif['GPSLatitudeRef'].description == 'North latitude' ||  this.selectedImageExif['GPSLatitudeRef'].description == 'N';
      const isEast = this.selectedImageExif['GPSLongitudeRef'].description == 'East longitude' || this.selectedImageExif['GPSLongitudeRef'].description == 'E';
      const lat = (typeof latVal == 'string') ? parseFloat(latVal.substring(0, latVal.length-1)) : latVal;
      const lng = (typeof lngVal == 'string') ? parseFloat(lngVal.substring(0, lngVal.length-1)) : lngVal;
      this.lat = isNorth ? lat : -1 * lat;
      this.lng = isEast ? lng : -1 * lng;
    } else {
      await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition((res) => {
          this.lat = res.coords.latitude;
          this.lng = res.coords.longitude;
          resolve(true);
        }, (err) => {
          console.log('geo error', err);
          reject();
        });
      }).catch((err) => {
        console.log('no location sorry', err);
      })
    }
  }

  private getTimestamp(): Date | undefined {
    const now = new Date();
    const start = this.eventService.startTime;
    const end = this.eventService.endTime;

    let imageDate: Date | undefined;

    if (this.selectedImageExif && this.selectedImageExif?.['DateTime']) {
      imageDate = this.parseDate(this.selectedImageExif?.['DateTime'].value[0]);
    }

    if (start && end) {
      if (!environment.testPhoto) return now;
      if (imageDate) return imageDate;
      if (this.livePhotoTime) return this.livePhotoTime;
      if (now >= start && now <= end) return now;
    }

    return;
  }

  async processImage() {
    if (!this.selectedImage || !this.selectedCategory) return;
    this.contentElem.scrollToTop();
    this.isScanning = true;
    this.isSearching = false
    this.isLoading = false
    this.startLoadingMessages()
    await this.getCurrentLocation()
    this.visionError = null;

    try {
      const multiTaxon = this.selectedCategory && this.selectedCategory.taxonIds.length !== 1;
      const visionTaxonId = multiTaxon ? undefined : this.selectedCategory.taxonIds[0];
      const taxonIds = await this.inatDataService.getSpeciesSuggestions(
        this.selectedImage,
        this.lat ?? 51.5074,
        this.lng ?? -0.1278,
        visionTaxonId
      );
      if (!taxonIds?.length) {
        this.visionError = "No suggestions found for this image. Try another photo or use manual search!";
        this.animalMatches = [];
        return;
      }
      const results = await this.inatDataService.getTaxaByIds(taxonIds)
      this.animalMatches = results.map((res: any): AnimalMatch => ({
        id: res.id,
        name: res.preferred_common_name || res.name,
        scientificName: res.name,
        default_photo: res.default_photo,
        observations_count: res.observations_count || 0
      }));
    } catch (err:any) {
      if (err.status == 500) {
        this.visionError = "No suggestions found for this image. Try another photo or use manual search!";
      } else {
        let message = 'We could not fetch any species suggestions. ';
        if (err.status) message = message + 'Error code: ' + err.status + '. ';
        if (err.error.messages) {
          message = message + err.error.messages;
        } else {
           message = message + 'Please check your internet connection and try again.';
        }
        this.alertController.create({
          header: 'Suggestions failed',
          message: message,
          buttons: ['OK']
        }).then(alert => alert.present());
      }
      return;
    } finally {
      this.isScanning = false;
      this.clearLoadingMessages();
    }
  }

  async confirmObservation() {
    if (!this.selectedImage || !this.selectedMatch || !this.event) return;
    this.isLoading = true;
    this.isScanning = false;
    this.isSearching = false;
    this.startLoadingMessages();

    try {
      const userId = this.authService.getCurrentUserUid();
      const team = this.teamService.currentTeam.getValue();
      const teamId = team?.code ?? undefined;
      const timestamp = this.getTimestamp();

      this.observation = await this.inatDataService.uploadObservation(
        this.selectedMatch!.name,
        this.selectedMatch!.id,
        this.lat,
        this.lng,
        timestamp
      );

      await Promise.all([
        this.inatDataService.uploadImage(this.observation.id, this.selectedImage!),
        this.inatDataService.saveObservationToFirebase(
          userId,
          this.observation,
          this.event!.fieldData.slug,
          teamId,
          this.selectedMatch!.default_photo?.license_code ? this.selectedMatch!.default_photo?.medium_url : null,
          timestamp
        )
      ]);
      if (this.observation.taxon.endemic) {
        this.speciesStatus = 'Endemic';
      } else if (this.observation.taxon.native) {
        this.speciesStatus = 'Native';
      } else if (this.observation.taxon.introduced) {
        this.speciesStatus = 'Introduced';
      }
      this.step = 4;
      this.isLoading = false;
    } catch (err) {
      const userId = this.authService.getCurrentUserUid();
      const team = this.teamService.currentTeam.getValue();
      const teamId = team?.code ?? undefined;
      this.offlineQueueService.imageToDataURL(this.selectedImage!).then(imageDataUrl => {
        this.offlineQueueService.queueObservation({
          id: this.observation?.id,
          image: imageDataUrl,
          match: this.selectedMatch!,
          category: this.selectedCategory,
          lat: this.lat,
          lng: this.lng,
          eventId: this.event?.fieldData.slug,
          timestamp: (this.getTimestamp() ?? new Date()).toISOString(),
          teamId: teamId,
          userId: userId,
        });
      });
      this.alertController.create({
        header: 'Upload failed',
        message: 'Your upload didn\'t complete. We saved it locally and will retry when you are back online.',
        buttons: [{ 
          text: 'OK',
          handler: () => {
            this.closeModal();
          } 
        }]
      }).then(alert => alert.present());
      return;
    } finally {
      this.clearLoadingMessages()
    }
  }

  async searchTaxa() {
    if (!this.searchQuery.trim()) {
      this.searchMatches = [];
      this.isSearching = false
      return;
    }

    this.isSearching = true;
    this.startLoadingMessages();

    try {
      const results = await this.inatDataService.searchTaxa(this.searchQuery.trim());
      this.searchMatches = results.map((res: any): AnimalMatch => ({
        id: res.id,
        name: res.preferred_common_name || res.name,
        scientificName: res.name,
        default_photo: res.default_photo,
        observations_count: res.observations_count || 0
      }));
    } catch (err) {
      this.searchMatches = [];
    } finally {
      this.isSearching = false;
      if (!this.isScanning) this.clearLoadingMessages();
    }
  }

  openiNaturalist(url?: string) {
    if (url) window.open(url, '_blank');
  }

  closeModal(completed: boolean = false) {
    this.modalCtrl.dismiss({ completed });
  }

  private parseDate(s: string) {
    var b = s.split(/\D/).map((s: string) => parseInt(s));
    return new Date(b[0],b[1]-1,b[2],b[3],b[4],b[5]);
  }

  private async compressImage(imgToCompress: string, quality: number): Promise<Blob> {
  // resizing the image
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  
  const file = await fetch(imgToCompress).then((res) => res.blob());
  const img = new Image()
  const url = window.URL || window.webkitURL
  const src = url.createObjectURL(file);

  img.src = src;
  await new Promise((resolve) => {
    img.onload = () => {
      context?.drawImage(img,0,0);
      url.revokeObjectURL(src);
      resolve(true);
    }
  })
  
  const proportion = img.height / img.width;
  const canvasWidth = 1500;
  const canvasHeight = 1500 * proportion;
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  
  context?.drawImage(
    img,
    0,
    0,
    canvasWidth,
    canvasHeight
  );
  // reducing the quality of the image
  const blob = await new Promise<Blob>((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          // showing the compressed image
          console.log('new blob', blob)
          const url = window.URL || window.webkitURL
          const src = url.createObjectURL(blob);
          console.log(src)
          resolve(blob);
        }
      },
      "image/jpeg",
      quality
    );
  })
  return blob;
}
}
