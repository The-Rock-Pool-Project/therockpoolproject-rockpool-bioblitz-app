import { Component } from '@angular/core';

interface PolicyDoc {
  name: string;
  url: string;
}

@Component({
  selector: 'app-policies',
  templateUrl: './policies.page.html',
  styleUrls: ['./policies.page.scss'],
  standalone: false,
})
export class PoliciesPage {
  // SharePoint folder with every policy doc.
  public folderUrl =
    'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies&ga=1';

  // Direct SharePoint links. A blank url falls back to folderUrl.
  public docs: PolicyDoc[] = [
    {
      name: 'Equal Opportunities & Diversity',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FThe%20Rock%20Pool%20Project%20%2D%20Equal%20Opportunities%20and%20Diversity%20policy%20%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
    {
      name: 'Health & Safety',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FThe%20Rock%20Pool%20Project%20Health%20%26%20Safety%20Policy%20v2%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
    {
      name: 'Volunteer Policy',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FThe%20Rock%20Pool%20Project%20Volunteer%20Policy%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
    {
      name: 'Safeguarding Policy',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FThe%20Rock%20Pool%20Project%20Safeguarding%20Policy%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
    {
      name: 'Privacy Policy',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FThe%20Rock%20Pool%20Project%20Privacy%20Policy%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
    {
      name: 'Social Media Policy',
      url: 'https://therockpoolprojectcouk-my.sharepoint.com/personal/bholt_therockpoolproject_co_uk/_layouts/15/onedrive.aspx?ga=1&id=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies%2FRock%20Pool%20Project%20%2D%20Social%20Media%20Policy%2Epdf&parent=%2Fpersonal%2Fbholt%5Ftherockpoolproject%5Fco%5Fuk%2FDocuments%2FPolicies%2FPolicies',
    },
  ];

  public openDoc(doc: PolicyDoc): void {
    const target = doc.url && doc.url.length > 0 ? doc.url : this.folderUrl;
    window.open(target, '_blank', 'noopener');
  }
}
