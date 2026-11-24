import type { Page } from '@playwright/test';

export async function openResearch(page: Page, workspace: 'Mission training' | 'Evolution' | 'Transfer lab') {
  const navigation = page.getByRole('navigation', {name:'Workspace'});
  await navigation.getByRole('button', {name:'Research tools'}).click();
  await navigation.getByRole('button', {name:workspace, exact:true}).click();
}
