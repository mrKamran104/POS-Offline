-- Create invoice_settings table for template management (admin only)
CREATE TABLE public.invoice_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  company_name text NOT NULL DEFAULT 'My Company',
  address text DEFAULT '',
  phone text DEFAULT '',
  email text DEFAULT '',
  footer_text text DEFAULT 'Thank you for your business!',
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.invoice_settings ENABLE ROW LEVEL SECURITY;

-- Only admin can manage settings
CREATE POLICY "Admins can manage invoice settings"
ON public.invoice_settings
FOR ALL
USING (has_role(auth.uid(), 'admin'::app_role));

-- All authenticated users can view settings (for printing)
CREATE POLICY "Authenticated users can view invoice settings"
ON public.invoice_settings
FOR SELECT
TO authenticated
USING (true);

-- Insert default settings
INSERT INTO public.invoice_settings (company_name, address, footer_text)
VALUES ('POS System', '123 Business Street, City', 'Thank you for your business!');

-- Add trigger for updated_at
CREATE TRIGGER update_invoice_settings_updated_at
BEFORE UPDATE ON public.invoice_settings
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at();