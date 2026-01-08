import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { Save, FileText, Info, Image, Loader2, Settings, Code } from 'lucide-react';

export default function Admin() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  
  // Invoice settings
  const { settings: invoiceSettings, loading: invoiceLoading, updateSettings: updateInvoice } = useInvoiceSettings();
  const [invoiceForm, setInvoiceForm] = useState({
    companyName: '',
    address: '',
    phone: '',
    email: '',
    footerText: '',
  });
  const [savingInvoice, setSavingInvoice] = useState(false);

  // About settings
  const { settings: aboutSettings, loading: aboutLoading, updateSettings: updateAbout } = useAboutSettings();
  const [aboutForm, setAboutForm] = useState({
    logoUrl: '',
    companyDescription: '',
    additionalInfo: '',
    developerFooterHtml: '',
  });
  const [savingAbout, setSavingAbout] = useState(false);

  useEffect(() => {
    if (!invoiceLoading) {
      setInvoiceForm({
        companyName: invoiceSettings.companyName || '',
        address: invoiceSettings.address || '',
        phone: invoiceSettings.phone || '',
        email: invoiceSettings.email || '',
        footerText: invoiceSettings.footerText || '',
      });
    }
  }, [invoiceLoading, invoiceSettings]);

  useEffect(() => {
    if (!aboutLoading) {
      setAboutForm({
        logoUrl: aboutSettings.logoUrl || '',
        companyDescription: aboutSettings.companyDescription || '',
        additionalInfo: aboutSettings.additionalInfo || '',
        developerFooterHtml: aboutSettings.developerFooterHtml || '',
      });
    }
  }, [aboutLoading, aboutSettings]);

  // Redirect non-admins
  if (!authLoading && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  const handleInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInvoice(true);
    try {
      await updateInvoice(invoiceForm);
      toast({ title: 'Invoice template updated successfully' });
    } catch {
      toast({ title: 'Failed to update invoice template', variant: 'destructive' });
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleAboutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAbout(true);
    try {
      await updateAbout({
        logoUrl: aboutForm.logoUrl || null,
        companyDescription: aboutForm.companyDescription || null,
        additionalInfo: aboutForm.additionalInfo || null,
        developerFooterHtml: aboutForm.developerFooterHtml || null,
      });
      toast({ title: 'About settings updated successfully' });
    } catch {
      toast({ title: 'Failed to update about settings', variant: 'destructive' });
    } finally {
      setSavingAbout(false);
    }
  };

  const loading = authLoading || invoiceLoading || aboutLoading;

  if (loading) {
    return (
      <div className="p-4 md:p-8 flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto">
      <div className="mb-6 md:mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <Settings className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">Admin Settings</h1>
            <p className="text-muted-foreground">Manage invoice templates and company information</p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="invoice" className="space-y-6">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="invoice" className="flex items-center gap-2">
            <FileText className="w-4 h-4" />
            <span className="hidden sm:inline">Invoice Template</span>
            <span className="sm:hidden">Invoice</span>
          </TabsTrigger>
          <TabsTrigger value="about" className="flex items-center gap-2">
            <Info className="w-4 h-4" />
            <span className="hidden sm:inline">About / Company</span>
            <span className="sm:hidden">About</span>
          </TabsTrigger>
        </TabsList>

        {/* Invoice Template Settings */}
        <TabsContent value="invoice">
          <form onSubmit={handleInvoiceSubmit} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Invoice Template</CardTitle>
                <CardDescription>Customize how your invoices appear when printed</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="companyName">Company Name</Label>
                    <Input
                      id="companyName"
                      value={invoiceForm.companyName}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, companyName: e.target.value })}
                      placeholder="Your Company Name"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone</Label>
                    <Input
                      id="phone"
                      value={invoiceForm.phone}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, phone: e.target.value })}
                      placeholder="+1 234 567 890"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={invoiceForm.email}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, email: e.target.value })}
                    placeholder="contact@company.com"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="address">Address</Label>
                  <Textarea
                    id="address"
                    value={invoiceForm.address}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, address: e.target.value })}
                    placeholder="123 Business Street&#10;City, State 12345"
                    rows={3}
                  />
                  <p className="text-xs text-muted-foreground">
                    Line breaks will be preserved on the invoice
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="footerText">Footer / Notes</Label>
                  <Textarea
                    id="footerText"
                    value={invoiceForm.footerText}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, footerText: e.target.value })}
                    placeholder="Thank you for your business!&#10;Returns accepted within 30 days."
                    rows={4}
                  />
                  <p className="text-xs text-muted-foreground">
                    Line breaks will be preserved on the invoice
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-end">
              <Button type="submit" disabled={savingInvoice}>
                {savingInvoice ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    Save Invoice Template
                  </>
                )}
              </Button>
            </div>
          </form>
        </TabsContent>

        {/* About / Company Settings */}
        <TabsContent value="about">
          <form onSubmit={handleAboutSubmit} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Image className="w-5 h-5" />
                  Logo & Branding
                </CardTitle>
                <CardDescription>Add your company logo URL for branding</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="logoUrl">Logo URL</Label>
                  <Input
                    id="logoUrl"
                    type="url"
                    value={aboutForm.logoUrl}
                    onChange={(e) => setAboutForm({ ...aboutForm, logoUrl: e.target.value })}
                    placeholder="https://example.com/logo.png"
                  />
                  <p className="text-xs text-muted-foreground">
                    Enter a direct URL to your logo image (PNG, JPG, or SVG recommended)
                  </p>
                </div>
                
                {aboutForm.logoUrl && (
                  <div className="p-4 bg-accent/50 rounded-lg">
                    <p className="text-sm text-muted-foreground mb-2">Preview:</p>
                    <img 
                      src={aboutForm.logoUrl} 
                      alt="Logo preview" 
                      className="max-h-32 object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Info className="w-5 h-5" />
                  Company Information
                </CardTitle>
                <CardDescription>Describe your business and add any relevant notes</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="companyDescription">Company Description</Label>
                  <Textarea
                    id="companyDescription"
                    value={aboutForm.companyDescription}
                    onChange={(e) => setAboutForm({ ...aboutForm, companyDescription: e.target.value })}
                    placeholder="Tell customers about your business..."
                    rows={4}
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="additionalInfo">Additional Information</Label>
                  <Textarea
                    id="additionalInfo"
                    value={aboutForm.additionalInfo}
                    onChange={(e) => setAboutForm({ ...aboutForm, additionalInfo: e.target.value })}
                    placeholder="Any other information you want to display (hours, policies, etc.)..."
                    rows={4}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Code className="w-5 h-5" />
                  Developer Footer
                </CardTitle>
                <CardDescription>Add developer/credits information shown at the bottom of the About page (HTML supported)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="developerFooterHtml">Footer HTML</Label>
                  <Textarea
                    id="developerFooterHtml"
                    value={aboutForm.developerFooterHtml}
                    onChange={(e) => setAboutForm({ ...aboutForm, developerFooterHtml: e.target.value })}
                    placeholder='Developed by <a href="https://example.com" target="_blank" class="underline text-primary">Your Company</a>'
                    rows={4}
                    className="font-mono text-sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    Enter raw HTML. It will be rendered as-is in the sticky footer on the About page.
                  </p>
                </div>
                
                {aboutForm.developerFooterHtml && (
                  <div className="p-4 bg-accent/50 rounded-lg">
                    <p className="text-sm text-muted-foreground mb-2">Preview:</p>
                    <div 
                      className="text-sm text-muted-foreground"
                      dangerouslySetInnerHTML={{ __html: aboutForm.developerFooterHtml }}
                    />
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="flex justify-end">
              <Button type="submit" disabled={savingAbout}>
                {savingAbout ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    Save About Settings
                  </>
                )}
              </Button>
            </div>
          </form>
        </TabsContent>
      </Tabs>
    </div>
  );
}
