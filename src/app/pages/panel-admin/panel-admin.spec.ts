import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PanelAdmin } from './panel-admin';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

describe('PanelAdmin', () => {
  let component: PanelAdmin;
  let fixture: ComponentFixture<PanelAdmin>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PanelAdmin],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(PanelAdmin);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
