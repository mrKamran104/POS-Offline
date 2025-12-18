-- Create updated_at function if not exists
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Create about_settings table for admin to manage company info
CREATE TABLE public.about_settings (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  logo_url text,
  company_description text,
  additional_info text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.about_settings ENABLE ROW LEVEL SECURITY;

-- Create policies
CREATE POLICY "Admins can manage about settings"
ON public.about_settings
FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated users can view about settings"
ON public.about_settings
FOR SELECT
TO authenticated
USING (true);

-- Insert default settings
INSERT INTO public.about_settings (company_description)
VALUES ('Welcome to our Point of Sale system.');

-- Add trigger for updated_at
CREATE TRIGGER update_about_settings_updated_at
BEFORE UPDATE ON public.about_settings
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();